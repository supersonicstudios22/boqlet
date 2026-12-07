package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.JobHandler;
import com.boqlet.api.worker.Jobs;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

@Component
class ExportJob implements JobHandler {
    private final JdbcTemplate database;

    ExportJob(JdbcTemplate database) {
        this.database = database;
    }

    @Override
    public String type() { return "export_xlsx"; }

    @Override
    public Map<String, Object> finished(Jobs.Attempt attempt, String status, JsonNode result) {
        if (!status.equals("succeeded")) return null;
        var output = result.path("output");
        // Review D-40: `fileKey` names any format's file (`export.<ext>`); a workbook also has `xlsxKey`.
        String key = output.hasNonNull("fileKey") ? Lenient.text(output.path("fileKey")) : Lenient.text(output.path("xlsxKey"));
        long bytes = Lenient.asLong(output.path("sizeBytes"));
        if (!java.util.Set.of("xlsx", "csv", "pdf", "ifc").stream().anyMatch(ext -> key.equals(attempt.attemptPrefix() + "export." + ext))
                || bytes <= 0) {
            throw new IllegalStateException("Invalid export artifact.");
        }
        database.update("UPDATE exports SET storage_key = ?, size_bytes = ? WHERE id = ? AND job_id = ?",
                key, bytes, attempt.subject(), attempt.id());
        return Map.of("exportId", attempt.subject());
    }
}
