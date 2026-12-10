package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.Comparison;
import com.boqlet.pricing.PricingApi.Deadline;
import com.boqlet.pricing.PricingApi.DeclineInput;
import com.boqlet.pricing.PricingApi.InvitationsAdd;
import com.boqlet.pricing.PricingApi.Offer;
import com.boqlet.pricing.PricingApi.OfferFill;
import com.boqlet.pricing.PricingApi.OfferInvitation;
import com.boqlet.pricing.PricingApi.OfferRequest;
import com.boqlet.pricing.PricingApi.OfferRequestCreate;
import com.boqlet.pricing.PricingApi.OfferRequestLine;
import com.boqlet.pricing.PricingApi.OfferRequestPatch;
import com.boqlet.pricing.PricingApi.OfferSave;
import com.boqlet.pricing.PricingApi.UpdateInput;
import com.boqlet.pricing.PricingApi.UpdateResult;
import com.boqlet.pricing.PricingApi.VendorRequestDetail;
import com.boqlet.pricing.PricingApi.VendorRequestSummary;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** F11: offer requests (the firm's side) and offers (the vendor's side, `/pricing/vendor/requests`). */
@RestController
@RequestMapping("/api/v1/pricing")
class OffersController {
    private final OfferRequests requests;
    private final Offers offers;

    OffersController(OfferRequests requests, Offers offers) {
        this.requests = requests;
        this.offers = offers;
    }

    // ── the firm ──
    @PostMapping("/boqs/{boqId}/offer-requests")
    ResponseEntity<OfferRequest> sendOfferRequest(@PathVariable UUID boqId, @RequestBody OfferRequestCreate input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(requests.send(boqId, PricingController.actor(), input));
    }

    @GetMapping("/projects/{projectId}/offer-requests")
    List<OfferRequest> listOfferRequests(@PathVariable UUID projectId, @RequestParam(required = false) String status,
                                         @RequestParam(required = false) UUID boqId) {
        return requests.list(projectId, PricingController.actor(), status, boqId);
    }

    @GetMapping("/offer-requests/{offerRequestId}")
    OfferRequest getOfferRequest(@PathVariable UUID offerRequestId) {
        return requests.get(offerRequestId, PricingController.actor());
    }

    @PatchMapping("/offer-requests/{offerRequestId}")
    OfferRequest updateOfferRequest(@PathVariable UUID offerRequestId, @RequestBody OfferRequestPatch patch) {
        return requests.update(offerRequestId, PricingController.actor(), patch);
    }

    @PostMapping("/offer-requests/{offerRequestId}/updates")
    UpdateResult sendOfferRequestUpdate(@PathVariable UUID offerRequestId, @RequestBody(required = false) UpdateInput input) {
        return requests.sendUpdate(offerRequestId, PricingController.actor(), input);
    }

    @PostMapping("/offer-requests/{offerRequestId}/close")
    OfferRequest closeOfferRequest(@PathVariable UUID offerRequestId) {
        return requests.close(offerRequestId, PricingController.actor());
    }

    @PostMapping("/offer-requests/{offerRequestId}/extend")
    OfferRequest extendOfferRequest(@PathVariable UUID offerRequestId, @RequestBody Deadline input) {
        return requests.extend(offerRequestId, PricingController.actor(), input);
    }

    @PostMapping("/offer-requests/{offerRequestId}/cancel")
    OfferRequest cancelOfferRequest(@PathVariable UUID offerRequestId) {
        return requests.cancel(offerRequestId, PricingController.actor());
    }

    @GetMapping("/offer-requests/{offerRequestId}/lines")
    List<OfferRequestLine> listOfferRequestLines(@PathVariable UUID offerRequestId, @RequestParam(required = false) Integer update) {
        return requests.lines(offerRequestId, PricingController.actor(), update);
    }

    @GetMapping("/offer-requests/{offerRequestId}/invitations")
    List<OfferInvitation> listOfferInvitations(@PathVariable UUID offerRequestId) {
        return requests.invitations(offerRequestId, PricingController.actor());
    }

    @PostMapping("/offer-requests/{offerRequestId}/invitations")
    List<OfferInvitation> addOfferInvitations(@PathVariable UUID offerRequestId, @RequestBody InvitationsAdd input) {
        return requests.addInvitations(offerRequestId, PricingController.actor(), input == null ? null : input.vendors());
    }

    @DeleteMapping("/offer-invitations/{invitationId}")
    ResponseEntity<Void> revokeOfferInvitation(@PathVariable UUID invitationId) {
        requests.revoke(invitationId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/offer-invitations/{invitationId}/remind")
    ResponseEntity<Void> remindVendor(@PathVariable UUID invitationId) {
        requests.remind(invitationId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/offer-requests/{offerRequestId}/comparison")
    Comparison getOfferComparison(@PathVariable UUID offerRequestId, @RequestParam(defaultValue = "false") boolean fillMissingWithMedian) {
        return requests.comparison(offerRequestId, PricingController.actor(), fillMissingWithMedian);
    }

    // ── the vendor ──
    @GetMapping("/vendor/requests")
    List<VendorRequestSummary> listMyRequests() {
        return offers.list(PricingController.actor());
    }

    @GetMapping("/vendor/requests/{invitationId}")
    VendorRequestDetail getMyRequest(@PathVariable UUID invitationId) {
        return offers.get(invitationId, PricingController.actor());
    }

    @GetMapping("/vendor/requests/{invitationId}/lines")
    List<OfferRequestLine> listMyRequestLines(@PathVariable UUID invitationId) {
        return offers.lines(invitationId, PricingController.actor());
    }

    @PostMapping("/vendor/requests/{invitationId}/decline")
    VendorRequestSummary declineRequest(@PathVariable UUID invitationId, @RequestBody(required = false) DeclineInput input) {
        return offers.decline(invitationId, PricingController.actor(), input);
    }

    @GetMapping("/vendor/requests/{invitationId}/offer")
    Offer getMyOffer(@PathVariable UUID invitationId) {
        return offers.offer(invitationId, PricingController.actor());
    }

    @PutMapping("/vendor/requests/{invitationId}/offer")
    Offer saveMyOffer(@PathVariable UUID invitationId, @RequestBody OfferSave input) {
        return offers.save(invitationId, PricingController.actor(), input);
    }

    @PostMapping("/vendor/requests/{invitationId}/offer/fill")
    OfferFill fillMyOfferFromPricebook(@PathVariable UUID invitationId) {
        return offers.fill(invitationId, PricingController.actor());
    }

    @PostMapping("/vendor/requests/{invitationId}/offer/submit")
    Offer submitMyOffer(@PathVariable UUID invitationId) {
        return offers.submit(invitationId, PricingController.actor());
    }

    @PostMapping("/vendor/requests/{invitationId}/offer/withdraw")
    Offer withdrawMyOffer(@PathVariable UUID invitationId) {
        return offers.withdraw(invitationId, PricingController.actor());
    }

    @GetMapping("/vendor/requests/{invitationId}/request.xlsx")
    ResponseEntity<byte[]> downloadRequestWorkbook(@PathVariable UUID invitationId) {
        return offers.workbook(invitationId, PricingController.actor());
    }

    @PostMapping("/vendor/requests/{invitationId}/offer/import")
    Offer importMyOffer(@PathVariable UUID invitationId, @RequestPart("file") MultipartFile file) {
        return offers.importFile(invitationId, PricingController.actor(), file);
    }
}
