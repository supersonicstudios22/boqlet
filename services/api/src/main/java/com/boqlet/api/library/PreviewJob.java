package com.boqlet.api.library;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.JobHandler;
import com.boqlet.api.worker.Jobs;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

@Component
class PreviewJob implements JobHandler {
    @Override
    public String type() {
        return "preview";
    }

    @Override
    public Map<String, Object> finished(Jobs.Attempt attempt, String status, JsonNode result) {
        if (!status.equals("succeeded")) return null;
        JsonNode output = result.path("output");
        String key = Lenient.text(output.path("previewKey"));
        if (!key.equals(attempt.attemptPrefix() + "preview.json")) throw new IllegalStateException("Invalid preview artifact.");
        var view = new LinkedHashMap<String, Object>();
        view.put("previewObjectKey", key);
        view.put("presetVersionId", Lenient.text(attempt.input().path("previewReport").path("presetVersionId")));
        view.put("lines", Lenient.asInt(output.path("lineCount")));
        view.put("compare", output.path("compare").isObject() ? output.path("compare") : null);
        return view;
    }
}
