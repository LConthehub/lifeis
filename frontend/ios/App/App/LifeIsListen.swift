import Foundation
import Capacitor
import Speech
import AVFoundation

/// Voice in cooking mode: hears "Next step" and "Go back" so messy hands never touch the screen.
/// The pages call it through frontend/src/device/cookVoice.js.
///
///   available({ language })               answers { available }: true only when this iPhone or iPad can turn speech
///                                         into words ON THE DEVICE for that language.
///   start({ language, next, back })       asks for the microphone and speech the first time, then listens until
///                                         stop(). `next` and `back` are the phrases to hear, in that language.
///   stop()
///   event "heard"                         { what: "next" } or { what: "back" }
///   event "stopped"                       listening ended by itself (a call or another app took the microphone)
///                                         and could not be started again
///
/// The sound never leaves the device: every request sets requiresOnDeviceRecognition, and start() refuses where
/// the device cannot do that. Nothing that is heard is kept; only the two commands reach the pages.
/// Compiled in the cloud only; not yet tried on a real iPhone. See docs/iphone.md.
@objc(LifeIsListen)
public class LifeIsListen: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LifeIsListen"
    public let jsName = "LifeIsListen"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "available", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private let engine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    /// The microphone hands sound over on its own thread, so the request it feeds is read and swapped under a lock.
    private let requestLock = NSLock()
    private var watching = false
    private var task: SFSpeechRecognitionTask?
    private var nextPhrases: [String] = []
    private var backPhrases: [String] = []
    private var on = false
    /// Counts the listening rounds, so an answer from an old round is ignored.
    private var round = 0
    private var lastHeard = Date.distantPast

    private func recognizerFor(_ language: String?) -> SFSpeechRecognizer? {
        if let language = language, !language.isEmpty { return SFSpeechRecognizer(locale: Locale(identifier: language)) }
        return SFSpeechRecognizer()
    }

    /// Lower case, with no accents, so "atrás" and "atras" are the same.
    private func plain(_ text: String) -> String {
        text.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).lowercased()
    }

    @objc func available(_ call: CAPPluginCall) {
        let found = recognizerFor(call.getString("language"))
        call.resolve(["available": found?.supportsOnDeviceRecognition ?? false])
    }

    @objc func start(_ call: CAPPluginCall) {
        guard let found = recognizerFor(call.getString("language")), found.supportsOnDeviceRecognition else {
            call.reject("This device can't turn speech into words by itself, so voice stays off.", "unavailable")
            return
        }
        let next = (call.getArray("next", String.self) ?? []).map { plain($0) }.filter { !$0.isEmpty }
        let back = (call.getArray("back", String.self) ?? []).map { plain($0) }.filter { !$0.isEmpty }
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else {
                call.reject("Speech recognition is not allowed for Life Is. You can allow it in Settings.", "denied")
                return
            }
            AVAudioSession.sharedInstance().requestRecordPermission { allowed in
                DispatchQueue.main.async {
                    guard allowed else {
                        call.reject("The microphone is not allowed for Life Is. You can allow it in Settings.", "denied")
                        return
                    }
                    self.quiet()
                    self.recognizer = found
                    self.nextPhrases = next
                    self.backPhrases = back
                    do {
                        try self.begin()
                        call.resolve()
                    } catch {
                        self.quiet()
                        call.reject("The microphone could not be started.", "failed")
                    }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.quiet()
            call.resolve()
        }
    }

    private func begin() throws {
        let session = AVAudioSession.sharedInstance()
        // Play and record, mixed with others, so the timers' beeps and any music keep playing.
        try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            guard let self = self else { return }
            self.requestLock.lock()
            let current = self.request
            self.requestLock.unlock()
            current?.append(buffer)
        }
        engine.prepare()
        try engine.start()
        on = true
        watch()
        listen()
    }

    /// A phone call, Siri, an alarm or new headphones can stop the microphone. When that is over, listening starts
    /// again. If it cannot, the pages are told, so the screen never says "Listening" when nothing is.
    private func watch() {
        guard !watching else { return }
        watching = true
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        center.addObserver(self, selector: #selector(engineChanged(_:)), name: .AVAudioEngineConfigurationChange, object: engine)
    }

    @objc private func interrupted(_ note: Notification) {
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        DispatchQueue.main.async {
            guard self.on, raw == AVAudioSession.InterruptionType.ended.rawValue else { return }
            self.restart()
        }
    }

    @objc private func engineChanged(_ note: Notification) {
        DispatchQueue.main.async {
            guard self.on, !self.engine.isRunning else { return }
            self.restart()
        }
    }

    private func restart() {
        do {
            if engine.isRunning { engine.stop() }
            try begin()
        } catch {
            quiet()
            notifyListeners("stopped", data: [:])
        }
    }

    /// One round of listening. A new round starts after each command, and when a round ends by itself.
    private func listen() {
        guard on, let recognizer = recognizer else { return }
        task?.cancel()
        round += 1
        let mine = round
        let fresh = SFSpeechAudioBufferRecognitionRequest()
        fresh.shouldReportPartialResults = true
        fresh.requiresOnDeviceRecognition = true   // the sound stays on the device
        fresh.contextualStrings = nextPhrases + backPhrases
        requestLock.lock()
        let old = request
        request = fresh
        requestLock.unlock()
        old?.endAudio()
        task = recognizer.recognitionTask(with: fresh) { [weak self] result, error in
            let words = result?.bestTranscription.formattedString
            let over = (result?.isFinal ?? false) || error != nil
            DispatchQueue.main.async {
                guard let self = self, self.on, self.round == mine else { return }
                var heard = false
                if let words = words { heard = self.look(words) }
                // Start over after a command (so it is not heard twice), when a round ends, and when the words pile up.
                if heard || over || (words?.count ?? 0) > 240 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + (over && !heard ? 0.4 : 0.05)) {
                        if self.on && self.round == mine { self.listen() }
                    }
                }
            }
        }
    }

    /// Whether the words so far hold a command. The one said last wins.
    private func look(_ words: String) -> Bool {
        let text = plain(words)
        var what: String?
        var place = text.startIndex
        for phrase in nextPhrases {
            if let found = text.range(of: phrase, options: .backwards), found.lowerBound >= place { what = "next"; place = found.lowerBound }
        }
        for phrase in backPhrases {
            if let found = text.range(of: phrase, options: .backwards), found.lowerBound >= place { what = "back"; place = found.lowerBound }
        }
        guard let command = what else { return false }
        // A command is taken once, even if the same words come back in the next partial answer.
        if Date().timeIntervalSince(lastHeard) < 1.2 { return true }
        lastHeard = Date()
        notifyListeners("heard", data: ["what": command])
        return true
    }

    private func quiet() {
        on = false
        round += 1
        task?.cancel()
        task = nil
        requestLock.lock()
        let old = request
        request = nil
        requestLock.unlock()
        old?.endAudio()
        if engine.isRunning { engine.stop() }
        engine.inputNode.removeTap(onBus: 0)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
