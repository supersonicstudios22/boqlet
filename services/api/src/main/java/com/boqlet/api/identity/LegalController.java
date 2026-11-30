package com.boqlet.api.identity;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.api.LegalApi;
import com.boqlet.contract.model.LegalDocument;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/** The terms of use and the privacy notice, for anyone (review D-10). */
@RestController
class LegalController implements LegalApi {
    static final Set<String> KINDS = Set.of(LegalDocuments.TERMS, LegalDocuments.PRIVACY);
    private final LegalDocuments documents;

    LegalController(LegalDocuments documents) {
        this.documents = documents;
    }

    @Override
    public ResponseEntity<LegalDocument> getLegalDocument(String kind) {
        if (!KINDS.contains(kind)) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The document was not found.", Map.of());
        return ResponseEntity.ok().header(HttpHeaders.CACHE_CONTROL, "no-store").body(documents.current(kind));
    }
}
