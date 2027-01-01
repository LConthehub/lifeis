import AppKit
import Vision

// Not part of the iPhone app. Reads the words back from the check's pictures and prints them (scripts/iphone-look.sh), so a
// word that is cut off, covered or too faint to read shows in the run's log without opening a picture. Runs on the Mac itself.
for path in CommandLine.arguments.dropFirst() {
    guard let image = NSImage(contentsOfFile: path)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let ask = VNRecognizeTextRequest()
    ask.recognitionLevel = .accurate
    ask.usesLanguageCorrection = false
    ask.minimumTextHeight = 0
    // In strips, so small words in a long picture are still read.
    var lines: [String] = []
    let strip = 1200
    for top in stride(from: 0, to: image.height, by: strip) {
        guard let part = image.cropping(to: CGRect(x: 0, y: top, width: image.width, height: min(strip + 60, image.height - top))) else { continue }
        do { try VNImageRequestHandler(cgImage: part).perform([ask]) } catch {
            // GitHub's Macs have no graphics chip for the careful reader.
            ask.usesCPUOnly = true
            do { try VNImageRequestHandler(cgImage: part).perform([ask]) } catch {
                ask.recognitionLevel = .fast
                do { try VNImageRequestHandler(cgImage: part).perform([ask]) } catch { print("could not read it: \(error.localizedDescription)"); break }
            }
        }
        for found in ask.results ?? [] {
            guard let text = found.topCandidates(1).first?.string else { continue }
            let box = found.boundingBox
            let x = Int(box.minX * CGFloat(part.width)), y = top + Int((1 - box.maxY) * CGFloat(part.height))
            lines.append("\(x),\(y) \(text)")
        }
    }
    print("== \((path as NSString).lastPathComponent) (\(image.width) x \(image.height))")
    print(lines.joined(separator: " | "))
}
