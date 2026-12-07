package com.boqlet.api.admin;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.contract.model.OpsLink;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Named links to the ops dashboards (review D-57): logs, metrics, the status page, wherever the operator
 * runs them. A platform setting (`platform_settings.ops_links`), shown on the health page; at most ten,
 * each an absolute http(s) address.
 */
@Service
class OpsLinks {
    static final int MAX = 10;
    private final JdbcTemplate database;
    private final StoredJson json;

    OpsLinks(JdbcTemplate database, StoredJson json) {
        this.database = database;
        this.json = json;
    }

    List<OpsLink> read() {
        var stored = json.read(database.queryForObject("SELECT ops_links::text FROM platform_settings", String.class), JsonNode.class);
        var links = new ArrayList<OpsLink>();
        for (var link : stored) links.add(new OpsLink(Lenient.text(link.path("label")), Lenient.text(link.path("url"))));
        return links;
    }

    void write(List<OpsLink> links) {
        var stored = links.stream().map(link -> Map.of("label", link.getLabel(), "url", link.getUrl())).toList();
        database.update("UPDATE platform_settings SET ops_links = CAST(? AS jsonb), updated_at = now()", json.tree(stored).toString());
    }

    /** The links as given, trimmed; a blank label or an address that isn't absolute http(s) is refused. */
    static List<OpsLink> valid(List<OpsLink> links) {
        if (links == null) return List.of();
        if (links.size() > MAX) throw AdminOrganisations.invalid("invalid_body", "Add at most " + MAX + " ops links.");
        var result = new ArrayList<OpsLink>();
        for (var link : links) {
            String label = link == null || link.getLabel() == null ? "" : link.getLabel().strip();
            String url = link == null || link.getUrl() == null ? "" : link.getUrl().strip();
            if (label.isEmpty() || label.length() > 60) throw AdminOrganisations.invalid("invalid_body", "Give each ops link a name of up to 60 characters.");
            if (!web(url)) throw AdminOrganisations.invalid("invalid_body", "Each ops link needs an http or https address.");
            result.add(new OpsLink(label, url));
        }
        return result;
    }

    static boolean web(String url) {
        if (url.isEmpty() || url.length() > 2000 || url.chars().anyMatch(Character::isWhitespace)) return false;
        try {
            var uri = new URI(url);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            return (scheme.equals("http") || scheme.equals("https")) && uri.getHost() != null;
        } catch (URISyntaxException invalid) {
            return false;
        }
    }
}
