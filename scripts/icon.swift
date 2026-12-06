// Draws the Claude Agents icon (a hub with three linked agents) and the menu-bar glyph. Original artwork.
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func png(_ ctx: CGContext, to path: String) {
    guard let img = ctx.makeImage(),
          let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil) else { fatalError("png") }
    CGImageDestinationAddImage(dest, img, nil)
    CGImageDestinationFinalize(dest)
}
func context(_ px: Int) -> CGContext {
    CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}
func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}
func gradient(_ colors: [CGColor], _ locs: [CGFloat]) -> CGGradient {
    CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB)!, colors: colors as CFArray, locations: locs)!
}
// a squircle, the shape macOS icons use
func squircle(_ rect: CGRect) -> CGPath {
    let p = CGMutablePath(); let n = 5.0
    let a = rect.width / 2, b = rect.height / 2, cx = rect.midX, cy = rect.midY
    for i in 0...360 {
        let t = Double(i) / 360 * 2 * .pi
        let c = cos(t), s = sin(t)
        let x = cx + a * CGFloat((c < 0 ? -1 : 1) * pow(abs(c), 2 / n))
        let y = cy + b * CGFloat((s < 0 ? -1 : 1) * pow(abs(s), 2 / n))
        if i == 0 { p.move(to: CGPoint(x: x, y: y)) } else { p.addLine(to: CGPoint(x: x, y: y)) }
    }
    p.closeSubpath(); return p
}

func drawIcon(_ px: Int) -> CGContext {
    let ctx = context(px); let k = CGFloat(px) / 1024
    ctx.scaleBy(x: k, y: k)
    let body = CGRect(x: 100, y: 100, width: 824, height: 824)
    // soft shadow under the tile
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -14), blur: 28, color: rgb(0x000000, 0.45))
    ctx.addPath(squircle(body)); ctx.setFillColor(rgb(0x14161D)); ctx.fillPath()
    ctx.restoreGState()
    ctx.saveGState()
    ctx.addPath(squircle(body)); ctx.clip()
    ctx.drawLinearGradient(gradient([rgb(0x2B3050), rgb(0x161925), rgb(0x0D0F16)], [0, 0.55, 1]), start: CGPoint(x: 300, y: 924), end: CGPoint(x: 700, y: 100), options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    ctx.drawRadialGradient(gradient([rgb(0xE5B582, 0.22), rgb(0xE5B582, 0)], [0, 1]), startCenter: CGPoint(x: 512, y: 520), startRadius: 0, endCenter: CGPoint(x: 512, y: 520), endRadius: 430, options: [])
    // faint grid dots
    ctx.setFillColor(rgb(0xFFFFFF, 0.05))
    for gx in stride(from: 150, to: 900, by: 56) { for gy in stride(from: 150, to: 900, by: 56) { ctx.fillEllipse(in: CGRect(x: gx, y: gy, width: 4, height: 4)) } }
    ctx.restoreGState()

    let c = CGPoint(x: 512, y: 500)
    let sats: [(CGPoint, UInt32, UInt32)] = [
        (CGPoint(x: 512, y: 500 + 268), 0xCBA6F7, 0x8E6BD6),
        (CGPoint(x: 512 + 232, y: 500 - 134), 0x7AA2F7, 0x4C74D1),
        (CGPoint(x: 512 - 232, y: 500 - 134), 0x8FD0A0, 0x4FA070),
    ]
    // links
    ctx.setLineCap(.round)
    ctx.setStrokeColor(rgb(0xFFFFFF, 0.28)); ctx.setLineWidth(10)
    for s in sats { ctx.move(to: c); ctx.addLine(to: s.0); ctx.strokePath() }
    ctx.setStrokeColor(rgb(0xFFFFFF, 0.10)); ctx.setLineWidth(6)
    ctx.move(to: sats[0].0); ctx.addLine(to: sats[1].0); ctx.addLine(to: sats[2].0); ctx.closePath(); ctx.strokePath()
    // satellites
    for s in sats {
        ctx.saveGState()
        ctx.setShadow(offset: .zero, blur: 40, color: rgb(s.1, 0.55))
        let r: CGFloat = 70
        ctx.addEllipse(in: CGRect(x: s.0.x - r, y: s.0.y - r, width: 2 * r, height: 2 * r)); ctx.clip()
        ctx.drawLinearGradient(gradient([rgb(s.1), rgb(s.2)], [0, 1]), start: CGPoint(x: s.0.x, y: s.0.y + r), end: CGPoint(x: s.0.x, y: s.0.y - r), options: [])
        ctx.restoreGState()
    }
    // hub
    ctx.saveGState()
    ctx.setShadow(offset: .zero, blur: 70, color: rgb(0xE5B582, 0.7))
    let R: CGFloat = 132
    ctx.addEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R)); ctx.clip()
    ctx.drawLinearGradient(gradient([rgb(0xFBE3C0), rgb(0xE5B582), rgb(0xC98B4B)], [0, 0.5, 1]), start: CGPoint(x: c.x - 40, y: c.y + R), end: CGPoint(x: c.x + 40, y: c.y - R), options: [])
    ctx.restoreGState()
    // highlight on the hub
    ctx.setFillColor(rgb(0xFFFFFF, 0.35)); ctx.fillEllipse(in: CGRect(x: c.x - 70, y: c.y + 52, width: 74, height: 34))
    // rim light on the tile
    ctx.saveGState(); ctx.addPath(squircle(body)); ctx.setStrokeColor(rgb(0xFFFFFF, 0.14)); ctx.setLineWidth(3); ctx.strokePath(); ctx.restoreGState()
    return ctx
}

// menu-bar glyph: black on clear, macOS tints it
func drawGlyph(_ px: Int) -> CGContext {
    let ctx = context(px); let k = CGFloat(px) / 18
    ctx.scaleBy(x: k, y: k)
    let c = CGPoint(x: 9, y: 9)
    let sats = [CGPoint(x: 9, y: 9 + 6.6), CGPoint(x: 9 + 5.7, y: 9 - 3.3), CGPoint(x: 9 - 5.7, y: 9 - 3.3)]
    ctx.setStrokeColor(rgb(0x000000)); ctx.setLineWidth(1.25); ctx.setLineCap(.round)
    for s in sats { ctx.move(to: c); ctx.addLine(to: s); ctx.strokePath() }
    ctx.setFillColor(rgb(0x000000))
    ctx.fillEllipse(in: CGRect(x: c.x - 3.4, y: c.y - 3.4, width: 6.8, height: 6.8))
    for s in sats { ctx.fillEllipse(in: CGRect(x: s.x - 2.1, y: s.y - 2.1, width: 4.2, height: 4.2)) }
    return ctx
}

let out = CommandLine.arguments[1]
let assets = CommandLine.arguments[2]
try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
for (name, px) in [("16x16", 16), ("16x16@2x", 32), ("32x32", 32), ("32x32@2x", 64), ("128x128", 128), ("128x128@2x", 256),
                   ("256x256", 256), ("256x256@2x", 512), ("512x512", 512), ("512x512@2x", 1024)] {
    png(drawIcon(px), to: "\(out)/icon_\(name).png")
}
png(drawGlyph(18), to: "\(assets)/menubarTemplate.png")
png(drawGlyph(36), to: "\(assets)/menubarTemplate@2x.png")
png(drawIcon(1024), to: "\(assets)/icon-1024.png")
print("icons drawn")
