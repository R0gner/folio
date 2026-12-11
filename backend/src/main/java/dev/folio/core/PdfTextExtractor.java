package dev.folio.core;

import java.io.File;
import java.io.IOException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.graphics.state.RenderingMode;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;

/**
 * PDF-to-text conversion with the same PDFBox 3 settings as PP's PDFBox3Adapter.convertToText(),
 * without its OSGi-only version lookup, plus an option to drop invisible (render mode 3) text.
 */
final class PdfTextExtractor {

    private PdfTextExtractor() {}

    static String extract(File file, boolean visibleOnly) throws IOException {
        try (PDDocument document = Loader.loadPDF(file)) {
            PDFTextStripper stripper = visibleOnly ? new VisibleTextStripper() : new PDFTextStripper();
            stripper.setSortByPosition(true);
            return stripper.getText(document);
        }
    }

    private static final class VisibleTextStripper extends PDFTextStripper {
        @Override
        protected void processTextPosition(TextPosition text) {
            if (getGraphicsState().getTextState().getRenderingMode() != RenderingMode.NEITHER) {
                super.processTextPosition(text);
            }
        }
    }
}
