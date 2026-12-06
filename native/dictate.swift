// Claude Agents dictation helper. Talks to the app with one JSON object per line on stdout.
//   dictate [--lang en_US] [--hint "a,b"]   live dictation from the microphone; "stop" on stdin finishes
//   dictate --file clip.aiff                transcribe a recording (used for self-tests)
//   dictate --status | --locales
import Foundation
import Speech
import AVFoundation

setvbuf(stdout, nil, _IOLBF, 0)
func emit(_ o: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: o), let s = String(data: d, encoding: .utf8) else { return }
  print(s); fflush(stdout)
}
let args = CommandLine.arguments
func arg(_ n: String) -> String? { if let i = args.firstIndex(of: n), i + 1 < args.count { return args[i + 1] }; return nil }
func fail(_ code: String, _ msg: String) -> Never { emit(["t": "error", "code": code, "msg": msg]); exit(1) }
func join(_ a: String, _ b: String) -> String { let x = a.trimmingCharacters(in: .whitespaces), y = b.trimmingCharacters(in: .whitespaces); return x.isEmpty ? y : y.isEmpty ? x : x + " " + y }

func speechName(_ s: SFSpeechRecognizerAuthorizationStatus) -> String { switch s { case .authorized: return "authorized"; case .denied: return "denied"; case .restricted: return "restricted"; default: return "notDetermined" } }
func micName(_ s: AVAuthorizationStatus) -> String { switch s { case .authorized: return "authorized"; case .denied: return "denied"; case .restricted: return "restricted"; default: return "notDetermined" } }

if args.contains("--status") { emit(["speech": speechName(SFSpeechRecognizer.authorizationStatus()), "mic": micName(AVCaptureDevice.authorizationStatus(for: .audio))]); exit(0) }
if args.contains("--locales") { emit(["locales": SFSpeechRecognizer.supportedLocales().map { $0.identifier }.sorted()]); exit(0) }

func makeRecognizer() -> SFSpeechRecognizer {
  let wanted = (arg("--lang") ?? "").replacingOccurrences(of: "-", with: "_")
  let ids = [wanted, Locale.current.identifier, "en_US"].filter { !$0.isEmpty }
  for id in ids { if let r = SFSpeechRecognizer(locale: Locale(identifier: id)), r.isAvailable { return r } }
  fail("unavailable", "Speech recognition is not available on this Mac right now.")
}
let hints: [String] = (arg("--hint") ?? "").split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }

func withSpeechAccess(_ go: @escaping () -> Void) {
  SFSpeechRecognizer.requestAuthorization { st in
    DispatchQueue.main.async {
      switch st {
      case .authorized: go()
      case .notDetermined: fail("speech-denied", "Speech recognition permission was not given.")
      default: fail("speech-denied", "Speech recognition is turned off for Claude Agents.")
      }
    }
  }
}

// ---------- transcribe a file ----------
if let path = arg("--file") {
  withSpeechAccess {
    let rec = makeRecognizer()
    let req = SFSpeechURLRecognitionRequest(url: URL(fileURLWithPath: path))
    req.addsPunctuation = true
    if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
    req.contextualStrings = hints
    _ = rec.recognitionTask(with: req) { result, error in
      if let r = result, r.isFinal { emit(["t": "final", "text": r.bestTranscription.formattedString, "onDevice": rec.supportsOnDeviceRecognition]); exit(0) }
      if let e = error { fail("failed", e.localizedDescription) }
    }
  }
  dispatchMain()
}

// ---------- live dictation ----------
final class Dictation {
  let rec: SFSpeechRecognizer
  let engine = AVAudioEngine()
  let lock = NSLock()
  var request: SFSpeechAudioBufferRecognitionRequest?
  var task: SFSpeechRecognitionTask?
  var committed = ""
  var current = ""
  var stopping = false
  var done = false
  var quickFails = 0
  var lastStart = Date()
  var lastLevel = Date.distantPast
  init(_ r: SFSpeechRecognizer) { rec = r }

  func begin() {
    do { try startEngine() } catch { fail("no-mic", "The microphone could not be started: \(error.localizedDescription)") }
    NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      guard let self = self, !self.stopping else { return }
      do { try self.startEngine() } catch { fail("no-mic", "The microphone changed and could not be restarted.") }
    }
    beginTask()
    emit(["t": "ready", "onDevice": rec.supportsOnDeviceRecognition])
  }

  func startEngine() throws {
    engine.stop(); engine.inputNode.removeTap(onBus: 0)
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw NSError(domain: "dictate", code: 1, userInfo: [NSLocalizedDescriptionKey: "No microphone found."]) }
    input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buf, _ in
      guard let self = self else { return }
      self.lock.lock(); let r = self.request; self.lock.unlock()
      r?.append(buf)
      let now = Date()
      if now.timeIntervalSince(self.lastLevel) > 0.05, let ch = buf.floatChannelData?[0] {
        self.lastLevel = now
        var sum: Float = 0; let n = Int(buf.frameLength)
        for i in 0..<n { sum += ch[i] * ch[i] }
        let rms = n > 0 ? (sum / Float(n)).squareRoot() : 0
        emit(["t": "level", "v": min(1.0, Double(rms) * 9.0)])
      }
    }
    engine.prepare()
    try engine.start()
  }

  func beginTask() {
    let req = SFSpeechAudioBufferRecognitionRequest()
    req.shouldReportPartialResults = true
    req.taskHint = .dictation
    req.addsPunctuation = true
    req.contextualStrings = hints
    if rec.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
    lock.lock(); request = req; lock.unlock()
    current = ""; lastStart = Date()
    task = rec.recognitionTask(with: req) { [weak self] result, error in
      DispatchQueue.main.async { self?.handle(result, error, req) }
    }
  }

  func handle(_ result: SFSpeechRecognitionResult?, _ error: Error?, _ req: SFSpeechAudioBufferRecognitionRequest) {
    lock.lock(); let live = (req === request); lock.unlock()
    if !live || done { return }
    if let r = result {
      current = r.bestTranscription.formattedString
      if r.isFinal { rollover() } else { emit(["t": "partial", "text": join(committed, current)]) }
    } else if error != nil { rollover() }
  }

  // one recognition task ended (time limit, silence or the user stopped): keep its text and carry on
  func rollover() {
    if !current.isEmpty { committed = join(committed, current); quickFails = 0 }
    else if Date().timeIntervalSince(lastStart) < 2 { quickFails += 1 }
    current = ""
    if stopping { return finish() }
    emit(["t": "partial", "text": committed])
    if quickFails >= 6 { fail("failed", "Speech recognition keeps stopping. Try again in a moment.") }
    lock.lock(); request?.endAudio(); request = nil; lock.unlock()
    beginTask()
  }

  func stop() {
    if stopping { return }
    stopping = true
    engine.stop(); engine.inputNode.removeTap(onBus: 0)
    lock.lock(); let r = request; lock.unlock()
    r?.endAudio()
    DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in self?.finish() }   // never hang
  }

  func finish() {
    if done { return }
    done = true
    committed = join(committed, current)
    emit(["t": "final", "text": committed])
    emit(["t": "end"])
    exit(0)
  }
}

var live: Dictation?
withSpeechAccess {
  func go() {
    let d = Dictation(makeRecognizer())
    live = d
    d.begin()
  }
  switch AVCaptureDevice.authorizationStatus(for: .audio) {
  case .authorized: go()
  case .notDetermined:
    AVCaptureDevice.requestAccess(for: .audio) { ok in DispatchQueue.main.async { if ok { go() } else { fail("mic-denied", "Microphone access was not given.") } } }
  default: fail("mic-denied", "Microphone access is turned off for Claude Agents.")
  }
}
DispatchQueue.global().async {
  while let line = readLine() {
    let l = line.trimmingCharacters(in: .whitespacesAndNewlines)
    if l == "stop" { DispatchQueue.main.async { if let d = live { d.stop() } else { exit(0) } } }
    if l == "cancel" { exit(0) }
  }
  exit(0)   // the app went away
}
signal(SIGTERM, SIG_IGN)
let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
term.setEventHandler { if let d = live { d.stop() } else { exit(0) } }
term.resume()
dispatchMain()
