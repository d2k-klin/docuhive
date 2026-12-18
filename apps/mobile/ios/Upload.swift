import Foundation
import Network
import Security
import CryptoKit

struct CaptureDetails: Codable, Sendable {
    var title = ""
    var category = ""
    var tags: [String] = []
}

struct Receipt: Codable, Sendable {
    enum State: String, Codable {
        case staged, processing, stored, quarantined, trash, linked, unverified
    }
    let proof: String
    let sha256: String
    let state: State
    var description: String {
        let message = switch state {
        case .staged: "Received · Waiting for processing"
        case .processing: "Processing in DocuHive"
        case .stored: "Storage verified"
        case .trash: "In Trash · Restore in DocuHive"
        case .quarantined: "Quarantined · Check in DocuHive"
        case .linked: "Linked original · Keep this copy"
        case .unverified: "Storage unverified · Check the vault"
        }
        return (status == .duplicate ? "Duplicate · " : "") + message
    }
    var check: [String: String] {
        ["document_id":document_id,"status":status.rawValue,"proof":proof]
    }

    static func digest(_ bytes: Data) -> String {
        SHA256.hash(data:bytes).map { String(format:"%02x",$0) }.joined()
    }

    func matches(_ files: [Data], previous: Receipt?) -> Bool {
        guard !files.isEmpty, previous == nil || previous?.check == check else { return false }
        let hashes = files.map(Self.digest).joined()
        return sha256 == (files.count == 1 ? hashes : Self.digest(Data(hashes.utf8)))
    }

    let document_id: String
    enum Status: String, Codable { case staged, duplicate }
    let status: Status

    // The local reverse proxy may return Content-Length or chunked HTTP/1.1.
    static func parse(_ data: Data) throws -> Receipt {
        guard let split = data.range(of: Data("\r\n\r\n".utf8)),
              let header = String(data: data[..<split.lowerBound], encoding: .utf8) else {
            throw CaptureError.response
        }
        let lines = header.lowercased().components(separatedBy: "\r\n")
        let first = lines[0].split(separator: " ")
        guard first.count >= 2, first[0] == "http/1.1" else { throw CaptureError.response }
        switch first[1] {
        case "202": break
        case "401", "403": throw CaptureError.token
        case "413": throw CaptureError.size
        case "415": throw CaptureError.unsupported
        case "422": throw CaptureError.details
        case "404": throw CaptureError.receipt
        default: throw CaptureError.response
        }
        var body = data[split.upperBound...]
        var decoded = Data()
        if lines.contains("transfer-encoding: chunked") {
            let crlf = Data("\r\n".utf8)
            while true {
                guard let line = body.range(of: crlf),
                      let count = Int(String(decoding: body[..<line.lowerBound], as: UTF8.self), radix: 16),
                      count >= 0, count <= 16384 else { throw CaptureError.response }
                body = body[line.upperBound...]
                guard body.count >= count + 2, body.dropFirst(count).starts(with: crlf) else {
                    throw CaptureError.response
                }
                if count == 0 { break }
                decoded.append(body.prefix(count))
                body = body.dropFirst(count + 2)
            }
        } else {
            guard lines.contains("content-length: \(body.count)") else { throw CaptureError.response }
            decoded = Data(body)
        }
        guard let result = try? JSONDecoder().decode(Self.self, from: decoded),
              result.proof.wholeMatch(of: /[0-9a-f]{64}/) != nil,
              result.sha256.wholeMatch(of: /[0-9a-f]{64}/) != nil,
              result.document_id.wholeMatch(of: /[0-9A-HJKMNP-TV-Z]{26}/) != nil else {
            throw CaptureError.response
        }
        return result
    }
}

// One request per connection. All mutable transfer state belongs to this serial queue.
final class Upload: @unchecked Sendable {
    private let queue = DispatchQueue(label: "eu.docuhive.capture.transfer")
    private var connection: NWConnection?
    private var continuation: CheckedContinuation<Receipt, Error>?
    private var response = Data()
    private var sent = false
    private var failedTrust = false
    private var body = Data()
    private var progress: @Sendable (Int) -> Void = { _ in }

    func send(_ server: Pairing, files: [Data], pdf: Bool, details: CaptureDetails, previous: Receipt?,
              progress: @escaping @Sendable (Int) -> Void) async throws -> Receipt {
        let result: Receipt = try await withCheckedThrowingContinuation { continuation in
            queue.async {
                self.continuation = continuation
                self.progress = progress
                do { try self.start(server, files, pdf: pdf, details: details, previous: previous) }
                catch { self.finish(.failure(error)) }
            }
        }
        guard result.matches(files, previous: previous) else { throw CaptureError.response }
        return result
    }

    private func start(_ server: Pairing, _ files: [Data], pdf: Bool, details: CaptureDetails, previous: Receipt?) throws {
        try server.validate()
        let profile = server.profile
        let ip = try profile.target()
        let local = try profile.wifiAddress()
        let boundary = UUID().uuidString
        guard (1...20).contains(files.count) else { throw CaptureError.size }
        let contentType: String
        let path: String
        if let previous {
            body = try JSONEncoder().encode(previous.check)
            path = "/api/upload/mobile/status"
            contentType = "application/json"
        } else {
            path = "/api/upload/mobile"
            contentType = "multipart/form-data; boundary=\(boundary)"
            body.append(contentsOf: "--\(boundary)\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n".utf8)
            body.append(try JSONEncoder().encode(details))
            body.append(contentsOf: "\r\n".utf8)
            var size = 0
            for (index, bytes) in files.enumerated() {
                guard !pdf || files.count == 1 else { throw CaptureError.file }
                size += bytes.count
                guard !bytes.isEmpty, size <= 50 * 1024 * 1024 else { throw CaptureError.size }
                let name = pdf ? "document.pdf" : "page-\(index+1).jpg"
                let type = pdf ? "application/pdf" : "image/jpeg"
                body.append(contentsOf: "--\(boundary)\r\nContent-Disposition: form-data; name=\"files\"; filename=\"\(name)\"\r\nContent-Type: \(type)\r\n\r\n".utf8)
                body.append(bytes)
                body.append(contentsOf: "\r\n".utf8)
            }
            body.append(contentsOf: "--\(boundary)--\r\n".utf8)
        }
        let header = [
            "POST \(path) HTTP/1.1",
            "Host: \(profile.authority)", "Authorization: Bearer \(server.token)",
            "Content-Type: \(contentType)",
            "Content-Length: \(body.count)", "Connection: close", "", ""
        ].joined(separator: "\r\n")
        let tls = NWProtocolTLS.Options()
        let options = tls.securityProtocolOptions
        sec_protocol_options_set_min_tls_protocol_version(options, .TLSv12)
        sec_protocol_options_add_tls_application_protocol(options, "http/1.1")
        sec_protocol_options_set_verify_block(options, { [weak self] _, input, complete in
            let trust = sec_trust_copy_ref(input).takeRetainedValue()
            let policy = SecPolicyCreateSSL(true, profile.address as CFString)
            guard let root = try? profile.certificate(),
                  SecTrustSetNetworkFetchAllowed(trust, false) == errSecSuccess,
                  SecTrustSetPolicies(trust, policy) == errSecSuccess,
                  SecTrustSetAnchorCertificates(trust, [root] as CFArray) == errSecSuccess,
                  SecTrustSetAnchorCertificatesOnly(trust, true) == errSecSuccess,
                  SecTrustEvaluateWithError(trust, nil) else {
                self?.failedTrust = true
                complete(false)
                return
            }
            complete(true)
        }, queue)
        let parameters = NWParameters(tls: tls)
        parameters.requiredInterfaceType = .wifi
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(local), port: .any)
        parameters.preferNoProxies = true
        parameters.prohibitedInterfaceTypes = [.cellular, .other, .wiredEthernet]
        let client = NWConnection(host: .ipv4(ip), port: profile.httpsPort, using: parameters)
        connection = client
        client.stateUpdateHandler = { [self] state in
            switch state {
            case .ready where !sent:
                guard let path = client.currentPath, path.usesInterfaceType(.wifi),
                      case let .hostPort(.ipv4(peer), _) = path.remoteEndpoint,
                      peer.rawValue == ip.rawValue else {
                    finish(.failure(CaptureError.wifi))
                    return
                }
                sent = true
                client.send(content: Data(header.utf8), completion: .contentProcessed { error in
                    if error != nil { self.finish(.failure(CaptureError.response)) }
                    else { self.write(0) }
                })
            case .failed, .cancelled: finish(.failure(failedTrust ? CaptureError.trust : CaptureError.wifi))
            default: break
            }
        }
        queue.asyncAfter(deadline: .now()+120) { [weak self] in
            guard let self else { return }
            self.finish(.failure(self.sent ? CaptureError.response : CaptureError.wifi))
        }
        client.start(queue: queue)
    }

    private func write(_ offset: Int) {
        guard let connection else { return }
        if offset == body.count { receive(); return }
        let end = min(offset + 512 * 1024, body.count)
        connection.send(content: body[offset..<end], completion: .contentProcessed { [self] error in
            if error != nil { finish(.failure(CaptureError.response)); return }
            progress(end * 100 / body.count)
            write(end)
        })
    }

    private func receive() {
        connection?.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [self] data, _, done, error in
            if let data { response.append(data) }
            if error != nil || response.count > 32768 { finish(.failure(CaptureError.response)) }
            else if done { finish(Result { try Receipt.parse(response) }) }
            else { receive() }
        }
    }

    private func finish(_ result: Result<Receipt, Error>) {
        connection?.stateUpdateHandler = nil
        connection?.cancel()
        connection = nil
        continuation?.resume(with: result)
        continuation = nil
    }
}
