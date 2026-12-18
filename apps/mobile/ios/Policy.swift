import Foundation
import Network
import Security
import CryptoKit

enum CaptureError: LocalizedError {
    case address, trust, file, token, wifi, size, response, storage, unsupported, details, receipt, connection

    var errorDescription: String? {
        switch self {
        case .connection: "This draft belongs to another connection. Reconnect or explicitly requeue."
        case .details: "Check the title, enabled category ID and tags."
        case .receipt: "Check the server version or request a new receipt."
        case .address: "Use a private IPv4 address and HTTPS port 443 or 8443 in the pairing file."
        case .trust: "Couldn’t verify DocuHive. Check the server’s address and certificate."
        case .file: "Choose a readable local image or PDF. Check available storage."
        case .token: "Check the upload token in DocuHive and pair again."
        case .wifi: "Join the server’s Wi-Fi and allow Local Network access in Settings."
        case .size: "Try a smaller document. Check the server limit and keep to 20 images or one PDF, up to 50 MB."
        case .response: "Upload unconfirmed. Check your archive and Wi-Fi, then retry."
        case .storage: "Unlock your device and check storage. Try again."
        case .unsupported: "The server couldn’t read this document. Choose images or one PDF."
        }
    }
}

struct Profile: Codable, Sendable {
    let address: String
    let root: Data
    var port: UInt16? = nil
    var authority: String { port == 8443 ? address + ":8443" : address }
    var httpsPort: NWEndpoint.Port { port == 8443 ? 8443 : .https }

    var fingerprint: String { SHA256.hash(data: root).map { String(format: "%02x", $0) }.joined() }

    func target() throws -> IPv4Address {
        guard port == nil || port == 443 || port == 8443,
              let ip = IPv4Address(address),
              ip.rawValue.map({ String($0) }).joined(separator: ".") == address else {
            throw CaptureError.address
        }
        let bytes = ip.rawValue
        guard bytes[0] == 10 || (bytes[0] == 172 && (16...31).contains(bytes[1]))
                || (bytes[0] == 192 && bytes[1] == 168) else { throw CaptureError.address }
        return ip
    }

    func certificate() throws -> SecCertificate {
        guard root.count <= 8192, let ca = SecCertificateCreateWithData(nil, root as CFData),
              SecCertificateCopyData(ca) as Data == root else { throw CaptureError.trust }
        return ca
    }

    // Only directly attached unicast addresses. Never resolve a host name.
    static func onLink(local: UInt32, mask: UInt32, target: UInt32) -> Bool {
        mask != 0 && ~mask >= 3 && local != target && local & mask == target & mask
            && target & ~mask != 0 && target & ~mask != ~mask
    }

    func wifiAddress() throws -> IPv4Address {
        let destination = try target().rawValue.reduce(UInt32(0)) { $0 << 8 | UInt32($1) }
        var first: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&first) == 0, let start = first else { throw CaptureError.wifi }
        defer { freeifaddrs(start) }
        var cursor = first
        while let entry = cursor?.pointee {
            cursor = entry.ifa_next
            guard String(cString: entry.ifa_name) == "en0",
                  let local = entry.ifa_addr, local.pointee.sa_family == AF_INET,
                  let mask = entry.ifa_netmask else { continue }
            func number(_ ptr: UnsafeMutablePointer<sockaddr>) -> UInt32 {
                ptr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) {
                    $0.pointee.sin_addr.s_addr.bigEndian
                }
            }
            if Self.onLink(local: number(local), mask: number(mask), target: destination) {
                var ip = number(local).bigEndian
                if let address = IPv4Address(Data(bytes: &ip, count: 4)) { return address }
            }
        }
        throw CaptureError.wifi
    }
}

// An absent port is a legacy profile. Never silently route an invalid port to 443.
extension Profile {
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        address = try fields.decode(String.self, forKey: .address)
        root = try fields.decode(Data.self, forKey: .root)
        port = fields.contains(.port) ? try fields.decode(UInt16.self, forKey: .port) : nil
        _ = try target()
    }
}

struct Pairing: Codable, Sendable {
    let profile: Profile
    let token: String
    var binding: String {
        Receipt.digest(Data((profile.authority+"|"+profile.fingerprint+"|"+token).utf8))
    }
    var prefix: String { String(token.dropFirst(3).prefix(8)) }

    func validate() throws {
        _ = try profile.target()
        _ = try profile.certificate()
        guard token.wholeMatch(of: /dh_[0-9a-f]{8}_[A-Za-z0-9_-]{43}/) != nil else {
            throw CaptureError.token
        }
    }

    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "eu.docuhive.capture",
         kSecAttrAccount as String: "pairing"]
    }

    static func load() throws -> Self? {
        var request = query
        request[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let bytes = item as? Data else { throw CaptureError.storage }
        let server = try JSONDecoder().decode(Self.self, from: bytes)
        try server.validate()
        return server
    }

    func save() throws {
        try validate()
        var record = Self.query
        record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        record[kSecValueData as String] = try JSONEncoder().encode(self)
        guard SecItemAdd(record as CFDictionary, nil) == errSecSuccess else { throw CaptureError.storage }
    }

    static func forget() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw CaptureError.storage }
    }
}
