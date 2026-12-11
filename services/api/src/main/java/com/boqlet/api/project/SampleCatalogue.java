package com.boqlet.api.project;

import com.boqlet.api.db.Lenient;
import com.boqlet.contract.model.SampleCatalogueEntry;
import com.boqlet.contract.model.SampleSource;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * P70: the public IFC models offered as sample projects (`samples/catalogue.json`, docs/product/sample-projects.md):
 * where each file is fetched from, the checksum it must match, and the credit and licence shown with it. The
 * catalogue is the allow-list: nothing else is ever fetched.
 */
@Component
public class SampleCatalogue {
    /** A file of an entry: fetched from `url` and checked against `sha256`, or bundled (the Duplex). */
    public record File(String name, String model, String discipline, String url, String sha256, long sizeBytes, boolean bundled) {}

    public record Entry(String id, boolean listed, String name, String schema, String credit, String licence,
                        String licenceUrl, String sourceUrl, List<File> files) {
        long sizeBytes() {
            return files.stream().mapToLong(File::sizeBytes).sum();
        }

        boolean bundled() {
            return files.stream().allMatch(File::bundled);
        }
    }

    private final Map<String, Entry> entries;

    SampleCatalogue() {
        this.entries = load();
    }

    /** The entry with this id, or null. */
    public Entry entry(String id) {
        return entries.get(id);
    }

    /** What `listSampleProjects` lists: the entries offered in the app, in the catalogue's order. */
    List<SampleCatalogueEntry> listed() {
        var listed = new ArrayList<SampleCatalogueEntry>();
        for (Entry e : entries.values()) {
            if (!e.listed()) continue;
            listed.add(new SampleCatalogueEntry(SampleCatalogueEntry.IdEnum.fromValue(e.id()), e.name(), e.schema(), e.sizeBytes(),
                    e.files().stream().map(File::discipline).distinct().toList(), e.credit(), e.licence(),
                    URI.create(e.licenceUrl()), URI.create(e.sourceUrl())));
        }
        return listed;
    }

    /** A project's `sampleSource`: its entry and whether its files are in. */
    SampleSource source(Entry e, SampleSource.StatusEnum status, String error) {
        return new SampleSource(e.id(), e.name(), e.credit(), e.licence(), URI.create(e.licenceUrl()), URI.create(e.sourceUrl()), status)
                .error(error);
    }

    private static Map<String, Entry> load() {
        JsonNode root;
        try (var input = new ClassPathResource("samples/catalogue.json").getInputStream()) {
            root = Lenient.mapper().readTree(input);
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        } catch (tools.jackson.core.JacksonException failure) {
            throw new UncheckedIOException(new IOException(failure));
        }
        var map = new LinkedHashMap<String, Entry>();
        for (JsonNode e : root.get("entries")) {
            var files = new ArrayList<File>();
            for (JsonNode f : e.get("files")) {
                boolean bundled = f.path("bundled").asBoolean(false);
                String url = bundled ? null : f.get("url").asString();
                if (!bundled && !url.startsWith("https://")) throw new IllegalStateException("A sample is fetched over HTTPS only: " + url);
                files.add(new File(f.get("name").asString(), f.get("model").asString(), f.get("discipline").asString(), url,
                        bundled ? null : f.get("sha256").asString(), f.get("sizeBytes").asLong(), bundled));
            }
            map.put(e.get("id").asString(), new Entry(e.get("id").asString(), e.get("listed").asBoolean(), e.get("name").asString(),
                    e.get("schema").asString(), e.get("credit").asString(), e.get("licence").asString(), e.get("licenceUrl").asString(),
                    e.get("sourceUrl").asString(), List.copyOf(files)));
        }
        return map;
    }
}
