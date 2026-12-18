import Foundation

for line in try String(contentsOfFile: "tests/addresses.txt", encoding: .utf8).split(separator: "\n") {
    let candidate = Profile(address: String(line.dropFirst()), root: Data())
    precondition(((try? candidate.target()) != nil) == line.hasPrefix("+"), String(line))
}
precondition(Profile.onLink(local: 0xc0a80105, mask: 0xffffff00, target: 0xc0a8010a))
for target: UInt32 in [0xc0a8020a,0xc0a80100,0xc0a801ff,0xc0a80105] {
    precondition(!Profile.onLink(local: 0xc0a80105, mask: 0xffffff00, target: target))
}
let legacy = Profile(address:"192.168.1.20", root:Data())
let custom = Profile(address:legacy.address, root:Data(), port:8443)
let standard = Profile(address:legacy.address, root:Data(), port:443)
let original = Pairing(profile:legacy, token:"test")
precondition(original.binding == Pairing(profile:standard, token:"test").binding)
for profile in [legacy, standard, custom] {
    let encoded = try JSONEncoder().encode(Pairing(profile:profile, token:"test"))
    let saved = try JSONDecoder().decode(Pairing.self, from:encoded)
    precondition(saved.profile.port == profile.port && saved.profile.authority == profile.authority)
}
for invalid in ["null", "false", "80", "8443.5", "-1", "65536", #""8443""#] {
    let data = Data(#"{"address":"192.168.1.20","root":"","port":\#(invalid)}"#.utf8)
    precondition((try? JSONDecoder().decode(Profile.self, from:data)) == nil)
}
precondition(legacy.authority == legacy.address && legacy.httpsPort.rawValue == 443)
precondition(custom.authority == "192.168.1.20:8443" && custom.httpsPort.rawValue == 8443)
precondition(Pairing(profile:legacy,token:"test").binding != Pairing(profile:custom,token:"test").binding)
precondition((try? Profile(address:legacy.address, root:Data(), port:80).target()) == nil)
let sample = Data("synthetic capture".utf8)
let proof = String(repeating:"d", count:64)
let json = """
{"status":"staged","document_id":"01ARZ3NDEKTSV4RRFFQ69G5FAV","state":"processing","proof":"\(proof)","sha256":"\(Receipt.digest(sample))"}
"""
let prefix = "HTTP/1.1 202 Accepted\r\n"
func receipt(_ text: String) -> Receipt? { try? Receipt.parse(Data(text.utf8)) }
let plain = "Content-Length: \(json.utf8.count)\r\n\r\n" + json
let pending = try Receipt.parse(Data((prefix+plain).utf8))
precondition(pending.state == .processing && pending.matches([sample], previous:nil))
precondition(!pending.matches([Data()],previous:nil))
precondition(!pending.matches([],previous:nil))
let dupe = json.replacingOccurrences(of: "staged", with: "duplicate")
let chunk = "Transfer-Encoding: chunked\r\n\r\n\(String(dupe.utf8.count, radix:16))\r\n\(dupe)\r\n0\r\n\r\n"
let duplicate = try Receipt.parse(Data((prefix+chunk).utf8))
precondition(duplicate.status == .duplicate && duplicate.state != .stored)
precondition(!duplicate.matches([sample],previous:pending))
let second = Data("second page".utf8)
let combined = Receipt.digest(Data((Receipt.digest(sample)+Receipt.digest(second)).utf8))
let verified = Receipt(proof:proof,sha256:combined,state:.stored,document_id:pending.document_id,status:.staged)
precondition(verified.matches([sample,second],previous:verified))
precondition(!verified.matches([second,sample],previous:verified))
precondition(receipt(prefix + plain.replacingOccurrences(of:"processing",with:"unverified"))?.state == .unverified)
precondition(receipt(prefix + plain.replacingOccurrences(of:"processing",with:"unaccepted")) == nil)
precondition(receipt("HTTP/1.1 307 Temporary Redirect\r\nLocation: https://example.org\r\n" + plain) == nil)
precondition(receipt(prefix + plain.dropLast()) == nil)
precondition(receipt(prefix + chunk.dropLast(5)) == nil)
precondition(receipt(prefix + "Content-Length: 2\r\n\r\n{}") == nil)
print("Swift LAN policy and receipt validation passed")
