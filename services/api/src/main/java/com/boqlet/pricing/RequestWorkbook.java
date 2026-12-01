package com.boqlet.pricing;

import com.boqlet.pricing.OfferMath.Frozen;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * The offer request as a workbook (F11 vendor side §4): one sheet, the request's lines with a hidden, locked line key
 * column, the line columns locked and the Rate and Note columns open, the sheet protected without a password (so a
 * vendor can't shift the lines by accident, and can unprotect it if they must). A minimal SpreadsheetML package written
 * here, so the module needs no engine sheet (modules.md: `sheets/pricing/` is not built); Excel and LibreOffice open it
 * and save it back as .xlsx or .csv, which `OfferImport` reads.
 */
final class RequestWorkbook {
    private RequestWorkbook() {}

    static final List<String> HEADER = List.of(OfferImport.KEY, OfferImport.POSITION, "Code", "Description", "Unit", "Quantity",
            OfferImport.RATE, OfferImport.NOTE);

    static byte[] write(String title, List<Frozen> lines, Map<String, BigDecimal> rates, Map<String, String> notes) {
        var sheet = new StringBuilder("""
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\
                <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>\
                <cols><col min="1" max="1" width="0" hidden="1" customWidth="1"/><col min="2" max="2" width="10" customWidth="1"/>\
                <col min="3" max="3" width="14" customWidth="1"/><col min="4" max="4" width="60" customWidth="1"/>\
                <col min="5" max="5" width="8" customWidth="1"/><col min="6" max="6" width="12" customWidth="1"/>\
                <col min="7" max="7" width="12" customWidth="1" style="1"/><col min="8" max="8" width="30" customWidth="1" style="1"/></cols>\
                <sheetData>""");
        sheet.append("<row r=\"1\">");
        for (int c = 0; c < HEADER.size(); c++) sheet.append(text(c, 1, HEADER.get(c), 2));
        sheet.append("</row>");
        int r = 2;
        for (Frozen line : lines) {
            sheet.append("<row r=\"").append(r).append("\">");
            sheet.append(text(0, r, line.key(), 0));
            sheet.append(text(1, r, line.positionNo(), 0));
            sheet.append(text(2, r, line.code() == null ? "" : line.code(), 0));
            sheet.append(text(3, r, line.description(), 0));
            sheet.append(text(4, r, line.unit(), 0));
            sheet.append(line.quantity() == null ? text(5, r, "", 0) : number(5, r, line.quantity(), 0));
            BigDecimal rate = rates.get(line.key());
            sheet.append(rate == null ? empty(6, r) : number(6, r, rate, 1));
            String note = notes.get(line.key());
            sheet.append(note == null || note.isBlank() ? empty(7, r) : text(7, r, note, 1));
            sheet.append("</row>");
            r++;
        }
        sheet.append("</sheetData><sheetProtection sheet=\"1\" objects=\"1\" scenarios=\"1\" formatColumns=\"0\" formatRows=\"0\"/>")
                .append("</worksheet>");
        String safeTitle = escape(title.length() > 31 ? title.substring(0, 31) : title).replaceAll("[\\[\\]:*?/\\\\]", " ");
        var files = new java.util.LinkedHashMap<String, String>();
        files.put("[Content_Types].xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\
                <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\
                <Default Extension="xml" ContentType="application/xml"/>\
                <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>\
                <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>\
                <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>\
                </Types>""");
        files.put("_rels/.rels", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>\
                </Relationships>""");
        files.put("xl/workbook.xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" \
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">\
                <sheets><sheet name="%s" sheetId="1" r:id="rId1"/></sheets></workbook>""".formatted(safeTitle.isBlank() ? "Offer" : safeTitle));
        files.put("xl/_rels/workbook.xml.rels", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\
                <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>\
                <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>\
                </Relationships>""");
        // Style 0: locked (the default); 1: open for input; 2: the header, bold and locked.
        files.put("xl/styles.xml", """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">\
                <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>\
                <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>\
                <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\
                <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>\
                <cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>\
                <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf>\
                <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>\
                <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>\
                </styleSheet>""");
        files.put("xl/worksheets/sheet1.xml", sheet.toString());
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            for (var file : files.entrySet()) {
                zip.putNextEntry(new ZipEntry(file.getKey()));
                zip.write(file.getValue().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
        return bytes.toByteArray();
    }

    private static String ref(int column, int row) {
        return (char) ('A' + column) + Integer.toString(row);
    }

    private static String text(int column, int row, String value, int style) {
        return "<c r=\"" + ref(column, row) + "\" t=\"inlineStr\"" + (style == 0 ? "" : " s=\"" + style + "\"") + "><is><t xml:space=\"preserve\">"
                + escape(value == null ? "" : value) + "</t></is></c>";
    }

    private static String number(int column, int row, BigDecimal value, int style) {
        return "<c r=\"" + ref(column, row) + "\"" + (style == 0 ? "" : " s=\"" + style + "\"") + "><v>" + value.toPlainString() + "</v></c>";
    }

    private static String empty(int column, int row) {
        return "<c r=\"" + ref(column, row) + "\" s=\"1\"/>";
    }

    /** XML text: the five entities, and no control characters XML can't hold. */
    static String escape(String value) {
        return value.replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F]", "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&apos;");
    }
}
