package org.eclipse.swt.graphics;

/**
 * Minimal stand-in for SWT's colour value class. PP core's {@code ColorConversion} (used by taxonomy
 * templates and random category colours) references it; Folio runs headless without SWT. Same public
 * shape: {@code red/green/blue} fields, HSB constructor (hue 0..360, saturation and brightness 0..1)
 * and {@link #getHSB()}.
 */
public final class RGB {

    public int red;
    public int green;
    public int blue;

    public RGB(int red, int green, int blue) {
        if (red < 0 || red > 255 || green < 0 || green > 255 || blue < 0 || blue > 255) {
            throw new IllegalArgumentException("RGB components must be 0..255");
        }
        this.red = red;
        this.green = green;
        this.blue = blue;
    }

    public RGB(float hue, float saturation, float brightness) {
        if (hue < 0 || hue > 360 || saturation < 0 || saturation > 1 || brightness < 0 || brightness > 1) {
            throw new IllegalArgumentException("HSB out of range");
        }
        float r;
        float g;
        float b;
        if (saturation == 0) {
            r = g = b = brightness;
        } else {
            float h = hue == 360 ? 0 : hue / 60f;
            int sector = (int) Math.floor(h);
            float f = h - sector;
            float p = brightness * (1 - saturation);
            float q = brightness * (1 - saturation * f);
            float t = brightness * (1 - saturation * (1 - f));
            switch (sector) {
                case 0 -> { r = brightness; g = t; b = p; }
                case 1 -> { r = q; g = brightness; b = p; }
                case 2 -> { r = p; g = brightness; b = t; }
                case 3 -> { r = p; g = q; b = brightness; }
                case 4 -> { r = t; g = p; b = brightness; }
                default -> { r = brightness; g = p; b = q; }
            }
        }
        this.red = (int) (r * 255 + 0.5);
        this.green = (int) (g * 255 + 0.5);
        this.blue = (int) (b * 255 + 0.5);
    }

    public float[] getHSB() {
        float r = red / 255f;
        float g = green / 255f;
        float b = blue / 255f;
        float max = Math.max(r, Math.max(g, b));
        float min = Math.min(r, Math.min(g, b));
        float delta = max - min;
        float hue = 0;
        if (delta != 0) {
            if (max == r) hue = (g - b) / delta;
            else if (max == g) hue = (b - r) / delta + 2;
            else hue = (r - g) / delta + 4;
            hue *= 60;
            if (hue < 0) hue += 360;
        }
        float saturation = max == 0 ? 0 : delta / max;
        return new float[] {hue, saturation, max};
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof RGB other && other.red == red && other.green == green && other.blue == blue;
    }

    @Override
    public int hashCode() {
        return (blue << 16) | (green << 8) | red;
    }

    @Override
    public String toString() {
        return "RGB {" + red + ", " + green + ", " + blue + "}";
    }
}
