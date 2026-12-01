package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.ImportResult;
import com.boqlet.pricing.PricingApi.ItemsBatch;
import com.boqlet.pricing.PricingApi.ItemsPage;
import com.boqlet.pricing.PricingApi.PriceMatch;
import com.boqlet.pricing.PricingApi.PriceSearchResult;
import com.boqlet.pricing.PricingApi.Pricebook;
import com.boqlet.pricing.PricingApi.PricebookCopy;
import com.boqlet.pricing.PricingApi.PricebookCreate;
import com.boqlet.pricing.PricingApi.PricebookPatch;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** F20 sections 1 and 3: the firm's pricebooks, "Pick a price" and remembered matches (openapi-pricing.yaml). */
@RestController
@RequestMapping("/api/v1/pricing")
class PricebooksController {
    private final Pricebooks pricebooks;
    private final PriceMatches matches;

    PricebooksController(Pricebooks pricebooks, PriceMatches matches) {
        this.pricebooks = pricebooks;
        this.matches = matches;
    }

    @GetMapping("/orgs/{orgId}/pricebooks")
    List<Pricebook> listOrgPricebooks(@PathVariable UUID orgId) {
        return pricebooks.list(orgId, PricingController.actor());
    }

    @PostMapping("/orgs/{orgId}/pricebooks")
    ResponseEntity<Pricebook> createOrgPricebook(@PathVariable UUID orgId, @RequestBody PricebookCreate input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(pricebooks.create(orgId, PricingController.actor(), input));
    }

    @GetMapping("/pricebooks/{pricebookId}")
    Pricebook getPricebook(@PathVariable UUID pricebookId) {
        return pricebooks.get(pricebookId, PricingController.actor());
    }

    @PatchMapping("/pricebooks/{pricebookId}")
    Pricebook updatePricebook(@PathVariable UUID pricebookId, @RequestBody PricebookPatch patch) {
        return pricebooks.update(pricebookId, PricingController.actor(), patch);
    }

    @DeleteMapping("/pricebooks/{pricebookId}")
    ResponseEntity<Void> deletePricebook(@PathVariable UUID pricebookId) {
        pricebooks.delete(pricebookId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/pricebooks/{pricebookId}/copy")
    ResponseEntity<Pricebook> copyPricebook(@PathVariable UUID pricebookId, @RequestBody(required = false) PricebookCopy input) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(pricebooks.copy(pricebookId, PricingController.actor(), input == null ? null : input.name()));
    }

    @GetMapping("/pricebooks/{pricebookId}/items")
    ItemsPage listPricebookItems(@PathVariable UUID pricebookId, @RequestParam(required = false) String cursor,
                                 @RequestParam(required = false) Integer limit, @RequestParam(required = false) String q,
                                 @RequestParam(required = false) String unit, @RequestParam(required = false) String trade) {
        return pricebooks.items(pricebookId, PricingController.actor(), cursor, limit, q, unit, trade);
    }

    @PostMapping("/pricebooks/{pricebookId}/items/batch")
    Pricebook batchPricebookItems(@PathVariable UUID pricebookId, @RequestBody ItemsBatch batch) {
        return pricebooks.batch(pricebookId, PricingController.actor(), batch);
    }

    @GetMapping("/pricebooks/{pricebookId}/items.csv")
    ResponseEntity<String> downloadPricebookCsv(@PathVariable UUID pricebookId, @RequestParam(defaultValue = "false") boolean empty) {
        return pricebooks.csv(pricebookId, PricingController.actor(), empty);
    }

    @PostMapping("/pricebooks/{pricebookId}/import")
    ImportResult importPricebook(@PathVariable UUID pricebookId, @RequestPart("file") MultipartFile file) {
        return pricebooks.importFile(pricebookId, PricingController.actor(), file);
    }

    @GetMapping("/orgs/{orgId}/price-search")
    List<PriceSearchResult> searchPricesForOrg(@PathVariable UUID orgId, @RequestParam(required = false) String q,
                                               @RequestParam(required = false) String unit, @RequestParam(required = false) String trade,
                                               @RequestParam(required = false) Integer limit) {
        return pricebooks.search(orgId, PricingController.actor(), q, unit, trade, limit);
    }

    @GetMapping("/orgs/{orgId}/price-matches")
    List<PriceMatch> listOrgPriceMatches(@PathVariable UUID orgId) {
        return matches.list(orgId, PricingController.actor());
    }

    @DeleteMapping("/price-matches/{matchId}")
    ResponseEntity<Void> deletePriceMatch(@PathVariable UUID matchId) {
        matches.delete(matchId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }
}
