package com.boqlet.api.boq;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.LineImportBuildRequest;
import com.boqlet.contract.model.LineImportBuildResponse;
import com.boqlet.contract.model.TableReadResponse;
import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * "Import lines" (review D-37): a CSV or Excel block of lines with no model behind them, read and mapped by the
 * engine (`lines-read`, `lines-build`), with the org's number format (review A-30). Nothing is stored here: the
 * app adds the lines through {@code applyLineEdits}, which audits and checks them like any manual line.
 */
@Service
class LineImports {
    private static final int UPLOAD_LIMIT = 20 << 20;
    private final BoqAccess access;
    private final ObjectStorage storage;
    private final WorkerClient worker;
    private final JdbcTemplate database;

    LineImports(BoqAccess access, ObjectStorage storage, WorkerClient worker, JdbcTemplate database) {
        this.access = access;
        this.storage = storage;
        this.worker = worker;
        this.database = database;
    }

    @Transactional
    public TableReadResponse read(UUID boq, UUID actor, MultipartFile file) {
        var scope = open(boq, actor);
        if (file == null || file.isEmpty()) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_file", "The file is empty.");
        if (file.getSize() > UPLOAD_LIMIT) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_file", "The file is larger than 20 MB.");
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("lines.csv");
        String key = ObjectStorage.orgPrefix(scope.project().getOrgId()) + "imports/lines/" + Ids.newId();
        try {
            storage.put(key, "application/octet-stream", file.getBytes());
        } catch (IOException error) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_file", "The file could not be uploaded.");
        }
        var input = new LinkedHashMap<String, Object>(Map.of("fileKey", key, "fileName", name));
        numberFormat(scope.project().getOrgId()).ifPresent(format -> input.put("numberFormat", format));
        try {
            return worker.rpc("lines-read", input, TableReadResponse.class);
        } catch (ApiException error) {
            if (error.status() == HttpStatus.BAD_REQUEST) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_file", error.getMessage());
            throw error;
        } finally {
            storage.delete(key);
        }
    }

    @Transactional
    public LineImportBuildResponse build(UUID boq, UUID actor, LineImportBuildRequest request) {
        var scope = open(boq, actor);
        var mapping = new LinkedHashMap<String, Object>();
        mapping.put("description", request.getDescription());
        if (request.getUnit() != null) mapping.put("unit", request.getUnit());
        if (request.getQuantity() != null) mapping.put("quantity", request.getQuantity());
        if (request.getCode() != null) mapping.put("code", request.getCode());
        var input = new LinkedHashMap<String, Object>(Map.of("rows", request.getRows(), "headerRow", request.getHeaderRow(), "mapping", mapping));
        if (request.getSystem() != null) input.put("system", request.getSystem());
        if (request.getKind() != null) input.put("kind", request.getKind().getValue());
        if (request.getDefaultUnit() != null) input.put("defaultUnit", request.getDefaultUnit());
        numberFormat(scope.project().getOrgId()).ifPresent(format -> input.put("numberFormat", format));
        LineImportBuildResponse built;
        try {
            built = worker.rpc("lines-build", input, LineImportBuildResponse.class);
        } catch (ApiException error) {
            if (error.status() == HttpStatus.BAD_REQUEST) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_body", error.getMessage());
            throw error;
        }
        return withoutExisting(boq, built);
    }

    /**
     * QA BUG-032: a row's id comes from its content, so a row the BoQ already holds comes back with the id of its
     * line, and adding the file again was refused whole ({@code 409 duplicate_id}) though only its changed rows were
     * new. The rows already there are left out and counted ({@code stats.existing}); the rest are added.
     */
    private LineImportBuildResponse withoutExisting(UUID boq, LineImportBuildResponse built) {
        if (built == null || built.getItems() == null || built.getItems().isEmpty()) return built;
        var ids = built.getItems().stream().map(row -> String.valueOf(row.getInput().getItem().get("id"))).toArray(String[]::new);
        var taken = new HashSet<>(database.queryForList(
                "SELECT item->'item'->>'id' FROM manual_items WHERE boq_id = ? AND item->'item'->>'id' = ANY (?)", String.class, boq, ids));
        if (taken.isEmpty()) {
            built.getStats().setExisting(0);
            return built;
        }
        var fresh = built.getItems().stream().filter(row -> !taken.contains(String.valueOf(row.getInput().getItem().get("id")))).toList();
        built.getStats().setExisting(built.getItems().size() - fresh.size());
        built.getStats().setLines(fresh.size());
        built.getStats().setToConfirm((int) fresh.stream().filter(row -> row.getInput().getItem().get("quantity") == null).count());
        built.setItems(new java.util.ArrayList<>(fresh));
        return built;
    }

    private BoqAccess.Scope open(UUID boq, UUID actor) {
        var scope = access.lockBill(boq, actor, "editLines");
        access.checkOpen(scope, true);
        return scope;
    }

    /** The firm's separators (review A-30), as ImportEdits sends them. */
    private Optional<Map<String, Object>> numberFormat(UUID org) {
        var rows = database.queryForList("""
                SELECT settings->'numberFormat'->>'decimal' AS decimal, settings->'numberFormat'->>'thousands' AS thousands
                FROM orgs WHERE id = ?""", org);
        if (rows.isEmpty() || rows.getFirst().get("decimal") == null) return Optional.empty();
        var format = new LinkedHashMap<String, Object>();
        format.put("decimal", rows.getFirst().get("decimal"));
        if (rows.getFirst().get("thousands") != null) format.put("thousands", rows.getFirst().get("thousands"));
        return Optional.of(format);
    }
}
