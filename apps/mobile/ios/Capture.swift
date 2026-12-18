import SwiftUI
import LocalAuthentication
import Vision
import UniformTypeIdentifiers
import VisionKit
import PhotosUI

@main
struct DocuHiveCapture: App {
    var body: some Scene {
        WindowGroup { CaptureView() }
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let finish: @MainActor (Result<VNDocumentCameraScan?, Error>) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let controller = VNDocumentCameraViewController()
        controller.delegate = context.coordinator
        return controller
    }
    func updateUIViewController(_ controller: VNDocumentCameraViewController, context: Context) {}

    @MainActor final class Coordinator: NSObject, @MainActor VNDocumentCameraViewControllerDelegate {
        let owner: Scanner
        init(_ owner: Scanner) { self.owner = owner }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                          didFinishWith scan: VNDocumentCameraScan) {
            owner.finish(.success(scan))
        }
        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            owner.finish(.success(nil))
        }
        func documentCameraViewController(_ controller: VNDocumentCameraViewController,
                                          didFailWithError error: Error) {
            owner.finish(.failure(error))
        }
    }
}

private struct PairScanner: UIViewControllerRepresentable {
    let finish: @MainActor (String?) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])],
                                               qualityLevel: .accurate, isHighlightingEnabled: true)
        scanner.delegate = context.coordinator
        Task { @MainActor in
            do { try scanner.startScanning() } catch { finish(nil) }
        }
        return scanner
    }
    func updateUIViewController(_ controller: DataScannerViewController, context: Context) {}

    @MainActor final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let parent: PairScanner
        init(_ parent: PairScanner) { self.parent = parent }
        func dataScanner(_ scanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            guard case .barcode(let code) = item else { return }
            scanner.stopScanning()
            parent.finish(code.payloadStringValue)
        }
    }
}

private struct DetailsView: View {
    @Environment(\.dismiss) private var dismiss
    let pdf: Bool
    @State var details: CaptureDetails
    @State var tags: String
    @State var expected: String
    let save: (CaptureDetails, Int?) throws -> Void
    @State private var warning = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Title", text:$details.title)
                TextField("Category ID from DocuHive", text:$details.category)
                    .autocorrectionDisabled().textInputAutocapitalization(.never)
                TextField("Tags separated by commas",text:$tags)
                if !pdf { TextField("Expected pages (1–20)",text:$expected).keyboardType(.numberPad) }
                Text("All fields are optional. Duplicates keep their existing details.")
                if !warning.isEmpty { Text(warning) }
                Button("Save details") {
                    let count = Int(expected)
                    details.tags = tags.split(separator:",").map { $0.trimmingCharacters(in:.whitespaces) }
                        .filter { !$0.isEmpty }
                    guard details.title.count <= 120, details.category.count <= 120,
                          details.tags.count <= 20, details.tags.allSatisfy({ $0.count <= 64 }),
                          expected.isEmpty || (1...20).contains(count ?? 0) else {
                        warning = "Use up to 120 characters per field, 20 tags of 64 characters, and 1–20 pages."
                        return
                    }
                    do { try save(details,count); dismiss() }
                    catch { warning = "Check your phone’s storage and retry." }
                }
            }
            .navigationTitle("Document details")
            .toolbar { Button("Cancel") { dismiss() } }
        }
    }
}

private struct CaptureView: View {
    @AppStorage("appLock") private var lockEnabled = false
    @State private var locked = true
    private struct DraftHistory: Identifiable {
        let id = UUID()
        let entries: [Draft.Entry]
    }
    @State private var history: DraftHistory?
    @State private var confirmQueue = false
    @State private var confirmLater = false
    @State private var editing = false
    @State private var qr = false
    @State private var warnings: [String] = []

    @Environment(\.scenePhase) private var phase
    @State private var draft = Draft.fresh()
    @State private var server: Pairing?
    @State private var pending: Profile?
    @State private var token = ""
    @State private var notice = ""
    @State private var picking = false
    @State private var profileMode = false
    @State private var scanning = false
    @State private var photo: PhotosPickerItem?
    @State private var progress: Int?
    @State private var remove: Int?
    @State private var confirmDelete = false
    @State private var confirmSend = false
    @State private var confirmForget = false
    @State private var readable = true
    @State private var loading = false

    private func attempt(_ operation: () throws -> Void) {
        do { notice = ""; try operation() }
        catch { notice = (error as? CaptureError ?? .file).localizedDescription }
    }

    private func load() {
        do {
            let recent = try Draft.list().first { !$0.archived }
            if let recent { draft = try Draft.load(recent.id) }
            readable = true
        }
        catch { readable = false; notice = "Draft unavailable. Unlock your phone and try again."; return }
        do { server = try Pairing.load() }
        catch { notice = "Couldn’t open the saved connection. Unlock your device and try again." }
    }

    var body: some View {
        Group {
            if locked && lockEnabled {
                VStack(spacing:16) {
                    Image(systemName:"lock.fill").font(.largeTitle)
                    Button("Unlock DocuHive") { authenticate(enable:false) }.buttonStyle(.borderedProminent)
                }
            } else {
                content
            }
        }
        .onAppear { if !lockEnabled { locked = false } }
        .onChange(of:phase) { _, value in
            if value == .background && lockEnabled {
                locked = true
                editing = false
                history = nil
                qr = false
                scanning = false
                token = ""
            }
        }
        .onChange(of: draft.pages, initial:true) { _,_ in warnings = draft.warnings }
        .onChange(of: draft.expected) { _,_ in warnings = draft.warnings }
    }

    private var content: some View {
        NavigationStack {
            List {
                Section {
                    Label("Local Wi-Fi only", systemImage: "wifi")
                    if let server {
                        Text("\(server.profile.authority)  ·  Token \(server.prefix)").font(.subheadline)
                    }
                    if !notice.isEmpty { Text(notice).accessibilityLabel("Status. \(notice)") }
                    if let progress {
                        ProgressView(value: Double(progress), total: 100) {
                            Text(progress == 100 ? "Waiting for confirmation…" : "Uploading · \(progress)%")
                        }
                    }
                }
                if !readable {
                    Button("Open draft again") { load() }
                } else {
                    Button("Drafts, queue and history") {
                        attempt { history = DraftHistory(entries: try Draft.list()) }
                    }
                    if !draft.empty { review }
                    if draft.binding == nil && draft.pdf == nil && draft.pages.count < 20 { addPages }
                    connection
                    Section {
                        Button(lockEnabled ? "Turn off app lock" : "Enable biometric app lock") {
                            if lockEnabled { lockEnabled = false }
                            else { authenticate(enable:true) }
                        }
                    } footer: { Text("Uses Face ID, Touch ID or your device passcode.") }
                }
            }
            .disabled(progress != nil || loading)
            .navigationTitle("DocuHive")
            .toolbar { if draft.binding == nil && draft.pages.count > 1 { EditButton() } }
        }
        .overlay {
            if phase != .active { Color(uiColor: .systemBackground).ignoresSafeArea() }
        }
        .task { if draft.empty && progress == nil { load() } }
        .sheet(item: $history) { library($0.entries) }
        .sheet(isPresented:$editing) {
            DetailsView(pdf:draft.pdf != nil, details:draft.details ?? CaptureDetails(),
                        tags:draft.details?.tags.joined(separator:", ") ?? "",
                        expected:draft.expected.map { String($0) } ?? "") { details, count in
                try draft.update { $0.details = details; $0.expected = count }
            }
        }
        .sheet(isPresented:$qr) {
            NavigationStack {
                PairScanner { result in
                    qr = false
                    attempt {
                        guard let result else { throw CaptureError.address }
                        try readProfile(Data(result.utf8))
                    }
                }
                .navigationTitle("Tap the pairing QR")
                .toolbar { Button("Cancel") { qr = false } }
            }
        }
        .fullScreenCover(isPresented: $scanning) {
            Scanner { result in
                scanning = false
                attempt {
                    guard let scan = try result.get() else { return }
                    try draft.update { next in
                        guard next.pages.count + scan.pageCount <= 20 else { throw CaptureError.size }
                        for index in 0..<scan.pageCount {
                            try autoreleasepool {
                                next.pages.append(try Draft.jpeg(scan.imageOfPage(at: index)))
                                if next.size > 50 * 1024 * 1024 { throw CaptureError.size }
                            }
                        }
                    }
                }
            }.ignoresSafeArea()
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: profileMode ? [.json] :
                        (draft.empty ? [.pdf, .image] : [.image])) { result in
            attempt {
                let url = try result.get()
                let bytes = try Draft.read(url, max: profileMode ? 16384 : 50 * 1024 * 1024)
                if profileMode {
                    try readProfile(bytes)
                } else { try draft.update { try $0.add(bytes) } }
            }
        }
        .onChange(of: photo) { _, selected in
            guard let selected else { return }
            loading = true
            Task {
                defer { loading = false; photo = nil }
                guard let bytes = try? await selected.loadTransferable(type: Data.self),
                      bytes.count <= 50 * 1024 * 1024 else {
                    notice = "Choose a photo saved locally under 50 MB."
                    return
                }
                attempt { try draft.update { try $0.add(bytes) } }
            }
        }
    }

    private var addPages: some View {
        Section {
            if VNDocumentCameraViewController.isSupported {
                Button { scanning = true } label: {
                    Label(draft.empty ? "Scan document" : "Scan more pages", systemImage: "doc.viewfinder")
                        .frame(maxWidth: .infinity, minHeight: 40)
                }.buttonStyle(.borderedProminent)
            }
            PhotosPicker(selection: $photo, matching: .images) {
                Label("Choose a photo", systemImage: "photo")
            }
            Button { profileMode = false; picking = true } label: {
                Label(draft.empty ? "Choose an image or PDF" : "Add an image", systemImage: "folder")
            }
        } footer: {
            Text("Review up to 20 images as one document or select one PDF. The limit is 50 MB. Drafts stay on this phone until cleared.")
        }
    }

    private var review: some View {
        Section {
            Text(draft.title).font(.headline)
            Text(draft.status)
            if draft.pdf != nil { Label("PDF document", systemImage: "doc.fill") }
            ForEach(draft.pages.indices, id: \.self) { i in
                HStack {
                    if let image = Draft.image(draft.pages[i], limit: 500) {
                        Image(uiImage: image).resizable().scaledToFit().frame(height: 130)
                    }
                    Spacer()
                    Menu("Page \(i + 1)") {
                        Button("Rotate right") {
                            attempt {
                                try draft.update { next in
                                    guard let image = UIImage(data: next.pages[i]) else { throw CaptureError.file }
                                    next.pages[i] = try Draft.jpeg(image, rotate: true)
                                }
                            }
                        }
                        if draft.pages.count > 1 {
                            Button("Remove", role: .destructive) { remove = i; confirmDelete = true }
                        }
                    }.disabled(draft.binding != nil)
                }
            }.onMove { from, to in
                guard draft.binding == nil else { return }
                attempt { try draft.update { $0.pages.move(fromOffsets: from, toOffset: to) } }
            }
            if !warnings.isEmpty { Label(warnings.joined(separator:"\n"), systemImage:"exclamationmark.triangle") }
            if draft.receipt == nil {
                Button("Document details") { editing = true }
            }
            if let server {
                if draft.receipt != nil {
                    Button("Refresh storage status") { transfer([draft.name]) }
                    if draft.receipt?.state == .stored {
                        Button("Verify and clear local copy", role:.destructive) { remove = nil; confirmDelete = true }
                    }
                } else {
                    Button(draft.queued ? "Retry upload" : "Upload privately") { confirmSend = true }
                }
                Button(draft.receipt == nil ? "Queue for later" : "Request a new receipt") { confirmLater = true }
                    .confirmationDialog("Queue a new private upload to \(server.profile.authority) with token \(server.prefix)? This replaces any previous receipt.",
                                        isPresented:$confirmLater, titleVisibility:.visible) {
                        Button("Queue") { queue(server,later:true) }
                    }
            }
        } header: {
            Text("Review  ·  \(ByteCountFormatter.string(fromByteCount: Int64(draft.size), countStyle: .file))")
        }
        .confirmationDialog(remove == nil ? "Verify storage again and delete this local copy?" : "Remove this page?",
                            isPresented:$confirmDelete,titleVisibility:.visible) {
            Button(remove == nil ? "Verify and clear" : "Remove page",role:.destructive) {
                if let remove {
                    attempt { try draft.update { $0.pages.remove(at:remove) } }
                } else { transfer([draft.name], clear:true) }
            }
        }
        .confirmationDialog("Send to \(server?.profile.authority ?? "") with token \(server?.prefix ?? "")?",
                            isPresented:$confirmSend,titleVisibility:.visible) {
            Button("Upload") { if let server { queue(server,later:false) } }
        } message: { Text((warnings + ["Check the page order and account."]).joined(separator:"\n")) }
    }

    private var connection: some View {
        Section("Connection") {
            if server != nil {
                Button("Forget connection", role: .destructive) { confirmForget = true }
                    .confirmationDialog("Remove this phone’s saved token?", isPresented: $confirmForget,
                                        titleVisibility: .visible) {
                        Button("Forget", role: .destructive) {
                            attempt { try Pairing.forget(); server = nil }
                        }
                    } message: { Text("The draft stays here. Revoke the token in DocuHive too.") }
            } else if let pending {
                Text("Compare this fingerprint with the one on your server at \(pending.authority).")
                Text(pending.fingerprint).font(.system(.caption, design: .monospaced))
                SecureField("Upload-only token", text: $token)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                Button("Fingerprint matches · Save") {
                    attempt {
                        let next = Pairing(profile: pending, token: token.trimmingCharacters(in: .whitespacesAndNewlines))
                        try next.save()
                        server = next
                        self.pending = nil
                        token = ""
                        notice = "Connection saved. The server will be verified on upload."
                    }
                }
                Button("Cancel") { self.pending = nil; token = "" }
            } else {
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    Button("Scan pairing QR") { qr = true }
                }
                Button("Pair with DocuHive") { profileMode = true; picking = true }
                Text("Choose docuhive-lan.json from your server. Create an Upload documents token in API tokens.")
                    .foregroundStyle(.secondary)
            }
        }
    }

    private func transfer(_ names: [String], clear: Bool = false) {
        guard progress == nil, let server, !locked else { return }
        progress = 0
        notice = ""
        Task {
            defer { progress = nil }
            var failure: CaptureError?
            for name in names {
                guard !locked && phase == .active else { break }
                do {
                    var item = try Draft.load(name)
                    guard item.binding == server.binding else { throw CaptureError.connection }
                    let result = try await Upload().send(server, files:item.files, pdf:item.pdf != nil,
                                details:item.details ?? CaptureDetails(), previous:item.receipt) { value in
                        Task { @MainActor in if progress != nil { progress = value } }
                    }
                    try item.accept(result, clear:clear)
                    if item.name == draft.name {
                        draft = item.cleared == true ? .fresh() : item
                    }
                    notice = item.cleared == true ? "Verified and cleared. Saved in history." : result.description
                } catch { failure = error as? CaptureError ?? .storage }
            }
            if let failure { notice = failure.localizedDescription }
            else if names.count > 1 { notice = "Queue checked. See history for each result." }
        }
    }

    private func queue(_ server: Pairing, later: Bool) {
        attempt {
            try draft.update { next in
                next.binding = server.binding
                next.receipt = nil
            }
            if later { notice = "Queued. Open your queue on Wi-Fi to send." }
            else { transfer([draft.name]) }
        }
    }

    private func library(_ entries: [Draft.Entry]) -> some View {
        NavigationStack {
            List {
                Button("Start another draft") { draft = .fresh(); notice = ""; history = nil }
                let queued = entries.filter(\.queued)
                if !queued.isEmpty, let server {
                    Button("Send queue (\(queued.count))") { confirmQueue = true }
                        .confirmationDialog("Send drafts queued for \(server.profile.authority) and this token?",
                            isPresented:$confirmQueue,titleVisibility:.visible) {
                            Button("Send") {
                                history = nil
                                transfer(queued.map(\.id))
                            }
                        }
                }
                if entries.isEmpty { Text("Scan or import a page to start your first draft.") }
                ForEach(entries) { entry in
                    Button {
                        history = nil
                        attempt { draft = try Draft.load(entry.id) }
                    } label: {
                        VStack(alignment:.leading) {
                            Text(entry.title)
                            Text(entry.date.formatted()).font(.caption)
                            Text(entry.status).font(.subheadline)
                        }
                    }.disabled(entry.archived)
                }
            }.navigationTitle("Drafts and history")
                .toolbar { Button("Done") { history = nil } }
        }
    }

    private func readProfile(_ bytes: Data) throws {
        guard bytes.count <= 16384 else { throw CaptureError.address }
        let profile = try JSONDecoder().decode(Profile.self, from: bytes)
        _ = try profile.target()
        _ = try profile.certificate()
        pending = profile
    }

    private func authenticate(enable: Bool) {
        Task {
            do {
                guard try await LAContext().evaluatePolicy(.deviceOwnerAuthentication,
                         localizedReason:"Protect your DocuHive drafts and upload token.") else { return }
                if enable { lockEnabled = true }
                else { locked = false }
            } catch { notice = "Unlock with biometrics or your device passcode and retry." }
        }
    }
}
