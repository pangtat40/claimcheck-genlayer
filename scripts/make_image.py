"""Build the 1600x900 X image. The GenLayer logo is cropped from the
real logo in ~/workspace/termsdrift-20261221.png (never redrawn)."""
from PIL import Image, ImageDraw, ImageFont

W, H = 1600, 900
BG = (8, 8, 14)
img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

# subtle grid + blue glow corner
for x in range(0, W, 80):
    d.line([(x, 0), (x, H)], fill=(18, 18, 28))
for y in range(0, H, 80):
    d.line([(0, y), (W, y)], fill=(18, 18, 28))
glow = Image.new("RGB", (W, H), BG)
gd = ImageDraw.Draw(glow)
gd.ellipse([950, -350, 1750, 450], fill=(16, 16, 70))
img = Image.blend(img, glow, 0.55)
d = ImageDraw.Draw(img)
for x in range(0, W, 80):
    d.line([(x, 0), (x, H)], fill=(20, 20, 32))
for y in range(0, H, 80):
    d.line([(0, y), (W, y)], fill=(20, 20, 32))

# real GenLayer logo, cropped from the TermsDrift image
src = Image.open("/home/hatch/workspace/termsdrift-20261221.png").convert("RGB")
logo = src.crop((72, 58, 425, 128))
# darken crop background to match BG (logo is white on near-black)
px = logo.load()
for j in range(logo.height):
    for i in range(logo.width):
        r, g, b = px[i, j]
        if r < 60 and g < 60 and b < 70:
            px[i, j] = BG
img.paste(logo, (72, 58))
d = ImageDraw.Draw(img)

SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"

def text(x, y, s, font, fill):
    d.text((x, y), s, font=font, fill=fill)

text(80, 185, "INTELLIGENT CONTRACT", ImageFont.truetype(MONOB, 30), (150, 160, 180))
text(76, 225, "ClaimCheck", ImageFont.truetype(BOLD, 118), (245, 245, 248))
text(80, 365, "Listings exaggerate. Specs don't.", ImageFont.truetype(BOLD, 44), (140, 150, 255))
for i, line in enumerate([
    "Register the marketing claim, the listing URL",
    "and the manufacturer evidence page. Validators",
    "fetch both and judge the claim under consensus.",
]):
    text(80, 440 + i * 46, line, ImageFont.truetype(SANS, 34), (175, 182, 198))

# verdict pills
pills = [("SUPPORTED", (30, 220, 110)), ("PARTIAL", (255, 190, 60)),
         ("FALSE", (255, 70, 70)), ("UNREACHABLE", (160, 168, 185))]
x = 80
for label, color in pills:
    f = ImageFont.truetype(MONOB, 26)
    w = d.textlength(label, font=f) + 36
    d.rounded_rectangle([x, 610, x + w, 662], radius=26, outline=color, width=3)
    d.text((x + 18, 622), label, font=f, fill=color)
    x += w + 18

text(80, 790, "False claim  ->  FLAGGED on-chain", ImageFont.truetype(BOLD, 38), (245, 245, 248))

# right card: listing vs evidence
card = [950, 185, 1520, 700]
d.rounded_rectangle([card[0] + 14, card[1] + 14, card[2] + 14, card[3] + 14],
                    radius=24, fill=(4, 4, 8))
d.rounded_rectangle(card, radius=24, fill=(22, 22, 34), outline=(70, 74, 95), width=2)
text(990, 220, "LISTING CLAIMS", ImageFont.truetype(MONOB, 26), (150, 160, 180))
d.line([(990, 262), (1480, 262)], fill=(70, 74, 95), width=2)
text(990, 285, '"40-hour battery!', ImageFont.truetype(BOLD, 36), (245, 245, 248))
text(990, 332, ' Fully waterproof."', ImageFont.truetype(BOLD, 36), (245, 245, 248))
text(990, 415, "MANUFACTURER SPEC", ImageFont.truetype(MONOB, 26), (150, 160, 180))
d.line([(990, 457), (1480, 457)], fill=(70, 74, 95), width=2)
for i, line in enumerate([
    "Battery: 40 h at min volume,",
    "9 h at 70%. Splash-proof (IPX4),",
    "not submersible.",
]):
    text(990, 480 + i * 42, line, ImageFont.truetype(SANS, 31), (195, 200, 214))
d.rounded_rectangle([990, 618, 1480, 672], radius=12, outline=(255, 190, 60), width=3)
text(1012, 630, "PARTIAL - conditions omitted", ImageFont.truetype(MONOB, 25), (255, 190, 60))

# FALSE stamp
d.rounded_rectangle([1180, 735, 1520, 822], radius=18, fill=(240, 45, 45))
text(1238, 758, "! FLAGGED", ImageFont.truetype(BOLD, 46), (255, 255, 255))

img.save("/home/hatch/workspace/claimcheck-20261222.png")
print("saved /home/hatch/workspace/claimcheck-20261222.png", img.size)
