package org.eclipse.swt.graphics;

/** Minimal stand-in for SWT's RGBA value class; see {@link RGB}. */
public final class RGBA {

    public RGB rgb;
    public int alpha;

    public RGBA(int red, int green, int blue, int alpha) {
        if (alpha < 0 || alpha > 255) throw new IllegalArgumentException("alpha must be 0..255");
        this.rgb = new RGB(red, green, blue);
        this.alpha = alpha;
    }

    public RGBA(float hue, float saturation, float brightness, float alpha) {
        if (alpha < 0 || alpha > 255) throw new IllegalArgumentException("alpha must be 0..255");
        this.rgb = new RGB(hue, saturation, brightness);
        this.alpha = (int) (alpha + 0.5);
    }

    public float[] getHSBA() {
        float[] hsb = rgb.getHSB();
        return new float[] {hsb[0], hsb[1], hsb[2], alpha};
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof RGBA other && other.alpha == alpha && other.rgb.equals(rgb);
    }

    @Override
    public int hashCode() {
        return rgb.hashCode() ^ (alpha << 24);
    }
}
