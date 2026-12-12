import UIKit
import ImageIO

struct Draft: Codable {
    // Optional keys allow earlier single-draft installations to upgrade in place.
    var identifier: UUID?
    var details: CaptureDetails?
    var expected: Int?
    var binding: String?
    var receipt: Receipt?
    var cleared: Bool?
    var name: String { identifier.map { "draft-" + $0.uuidString } ?? "draft" }
    var queued: Bool { binding != nil && receipt == nil && cleared != true }
    var title: String {
        if let text = details?.title, !text.isEmpty { return text }
        return pdf == nil ? "Document" : "PDF"
    }
    var status: String {
        if cleared == true { return "Stored · Local copy cleared" }
        return receipt?.description ?? (queued ? "Queued · Ready to retry" : "Draft")
    }
    var files: [Data] { pdf.map { [$0] } ?? pages }
    var pages: [Data] = []
    var pdf: Data?
    var empty: Bool { pages.isEmpty && pdf == nil }
    var size: Int { pdf?.count ?? pages.reduce(0) { $0 + $1.count } }

    private static func folder() throws -> URL {
        var url = URL.applicationSupportDirectory.appending(path: "Capture", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try url.setResourceValues(values)
        return url
    }

    struct Entry: Identifiable {
        let id: String
        let title: String
        let date: Date
        let status: String
        let archived: Bool
        let queued: Bool
    }

    static func list() throws -> [Entry] {
        let urls = try FileManager.default.contentsOfDirectory(at: folder(),
                includingPropertiesForKeys: [.contentModificationDateKey])
        var entries: [Entry] = []
        for url in urls where url.lastPathComponent == "draft" || url.lastPathComponent.hasPrefix("draft-") {
            try autoreleasepool {
                let item = try load(url.lastPathComponent)
                let date = try url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
                entries.append(Entry(id:item.name, title:item.title, date:date ?? .distantPast,
                                     status:item.status, archived:item.cleared == true, queued:item.queued))
            }
        }
        return entries.sorted { $0.date > $1.date }
    }

    static func load(_ name: String) throws -> Self {
        let url = try folder().appending(path: name)
        let item = try PropertyListDecoder().decode(Self.self, from: Data(contentsOf: url))
        guard item.name == name else { throw CaptureError.storage }
        return item
    }

    static func fresh() -> Self { Self(identifier: UUID()) }

    mutating func accept(_ result: Receipt, clear: Bool) throws {
        guard result.matches(files, previous: receipt) else { throw CaptureError.response }
        let verified = clear && receipt != nil && result.state == .stored
        try update { next in
            next.receipt = result
            if verified {
                next.pages = []
                next.pdf = nil
                next.cleared = true
                next.receipt = nil
                next.binding = nil
            }
        }
    }

    mutating func update(_ change: (inout Self) throws -> Void) throws {
        var next = self
        try change(&next)
        guard next.size <= 50 * 1024 * 1024, next.pages.count <= 20,
              next.pdf == nil || next.pages.isEmpty else { throw CaptureError.size }
        guard !next.empty || next.cleared == true else { throw CaptureError.storage }
        let url = try Self.folder().appending(path: name)
        let encoder = PropertyListEncoder()
        encoder.outputFormat = .binary
        try encoder.encode(next).write(to: url, options: [.atomic, .completeFileProtection])
        self = next
    }

    static func read(_ url: URL, max: Int) throws -> Data {
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        let stream = try FileHandle(forReadingFrom: url)
        defer { try? stream.close() }
        let bytes = try stream.read(upToCount: max + 1) ?? Data()
        guard !bytes.isEmpty, bytes.count <= max else { throw CaptureError.size }
        return bytes
    }

    static func image(_ bytes: Data, limit: Int) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(bytes as CFData, nil),
              CGImageSourceGetCount(source) == 1,
              let type = CGImageSourceGetType(source),
              ["public.jpeg", "public.png", "public.heic", "public.heif", "org.webmproject.webp"]
                .contains(type as String) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: limit
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { return nil }
        return UIImage(cgImage: image)
    }

    static func jpeg(_ image: UIImage, rotate: Bool = false) throws -> Data {
        let w = image.size.width, h = image.size.height
        guard min(w,h) > 0 else { throw CaptureError.file }
        let scale = min(1, 2400 / max(w,h))
        let size = CGSize(width: (rotate ? h : w) * scale, height: (rotate ? w : h) * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.88) { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            if rotate {
                ctx.cgContext.translateBy(x: size.width, y: 0)
                ctx.cgContext.rotate(by: .pi / 2)
            }
            image.draw(in: CGRect(x: 0, y: 0, width: w * scale, height: h * scale))
        }
    }

    mutating func add(_ bytes: Data) throws {
        guard pdf == nil else { throw CaptureError.file }
        if bytes.starts(with: "%PDF-".utf8), pages.isEmpty { pdf = bytes; return }
        guard let image = Self.image(bytes, limit: 2400) else { throw CaptureError.file }
        pages.append(try Self.jpeg(image))
    }
}

extension Draft {
    // Local hints only. Never remove a page based on a similarity or image-quality score.
    var warnings: [String] {
        var notes: [String] = []
        guard pdf == nil else { return notes }
        if let expected, expected > pages.count {
            notes.append("Missing pages? Expected \(expected), found \(pages.count).")
        }
        let n = 128
        var shapes: [[Int]] = []
        for (index, bytes) in pages.enumerated() {
            var pixels = [UInt8](repeating: 0, count: n*n)
            let rendered = pixels.withUnsafeMutableBytes { raw -> Bool in
                guard let image = Self.image(bytes, limit: 512)?.cgImage,
                      let ctx = CGContext(data: raw.baseAddress, width: n, height: n,
                         bitsPerComponent: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(),
                         bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
                ctx.interpolationQuality = .high
                ctx.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n))
                return true
            }
            guard rendered else { notes.append("Check page \(index+1). Preview unavailable."); break }
            var shape = [Int](repeating: 0, count: 256)
            var contrast = 0, clipped = 0, dark = 0
            let values = pixels.map { Int($0) }
            for y in 0..<n {
                for x in 0..<n {
                    let i = y*n+x, p = values[i]
                    shape[y/8*16+x/8] += p
                    if p >= 253 { clipped += 1 }
                    if p < 195 { dark += 1 }
                    if x > 0 && x < n-1 && y > 0 && y < n-1 {
                        let laplace = 4*p-values[i-1]-values[i+1]-values[i-n]-values[i+n]
                        contrast += laplace*laplace
                    }
                }
            }
            if contrast < n*n*95 { notes.append("Page \(index+1) may be blurry or blank.") }
            if clipped > n*n/30 && clipped < n*n*2/3 && dark > n*n/10 {
                notes.append("Check page \(index+1) for glare.")
            }
            if let match = shapes.firstIndex(where: { prior in
                zip(prior,shape).reduce(0) { $0 + abs($1.0-$1.1) } < 3*n*n
            }) {
                notes.append("Pages \(match+1) and \(index+1) look alike.")
            }
            shapes.append(shape)
        }
        return notes
    }
}
