package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.AdminVendor;
import com.boqlet.pricing.PricingApi.InvitationPreview;
import com.boqlet.pricing.PricingApi.PriceMatch;
import com.boqlet.pricing.PricingApi.PriceSearchResult;
import com.boqlet.pricing.PricingApi.Pricebook;
import com.boqlet.pricing.PricingApi.PricebookCreate;
import com.boqlet.pricing.PricingApi.PricingMe;
import com.boqlet.pricing.PricingApi.SharedChoice;
import com.boqlet.pricing.PricingApi.VendorFirm;
import com.boqlet.pricing.PricingApi.VendorInvite;
import com.boqlet.pricing.PricingApi.VendorLink;
import com.boqlet.pricing.PricingApi.VendorLinkPatch;
import com.boqlet.pricing.PricingApi.VendorProfile;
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
import org.springframework.web.bind.annotation.RestController;

/** F17: the firm's vendor directory, the vendor invitation, the vendor's profile, firms and pricebooks, the admin list. */
@RestController
@RequestMapping("/api/v1/pricing")
class VendorsController {
    private final Vendors vendors;
    private final Pricebooks pricebooks;
    private final PriceMatches matches;

    VendorsController(Vendors vendors, Pricebooks pricebooks, PriceMatches matches) {
        this.vendors = vendors;
        this.pricebooks = pricebooks;
        this.matches = matches;
    }

    @GetMapping("/me")
    PricingMe getPricingMe() {
        return vendors.me(PricingController.actor());
    }

    // ── the firm's directory ──
    @GetMapping("/orgs/{orgId}/vendors")
    List<VendorLink> listVendors(@PathVariable UUID orgId, @RequestParam(required = false) String trade,
                                 @RequestParam(required = false) String status, @RequestParam(required = false) String q) {
        return vendors.list(orgId, PricingController.actor(), trade, status, q);
    }

    @PostMapping("/orgs/{orgId}/vendors")
    ResponseEntity<VendorLink> inviteVendor(@PathVariable UUID orgId, @RequestBody VendorInvite input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(vendors.invite(orgId, PricingController.actor(), input));
    }

    @GetMapping("/vendor-links/{vendorLinkId}")
    VendorLink getVendorLink(@PathVariable UUID vendorLinkId) {
        return vendors.get(vendorLinkId, PricingController.actor());
    }

    @PatchMapping("/vendor-links/{vendorLinkId}")
    VendorLink updateVendorLink(@PathVariable UUID vendorLinkId, @RequestBody VendorLinkPatch patch) {
        return vendors.update(vendorLinkId, PricingController.actor(), patch);
    }

    @DeleteMapping("/vendor-links/{vendorLinkId}")
    ResponseEntity<Void> removeVendorLink(@PathVariable UUID vendorLinkId) {
        vendors.remove(vendorLinkId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/vendor-links/{vendorLinkId}/resend")
    VendorLink resendVendorInvitation(@PathVariable UUID vendorLinkId) {
        return vendors.resend(vendorLinkId, PricingController.actor());
    }

    // ── the invitation (signed in) ──
    @GetMapping("/vendor-invitations/{token}")
    InvitationPreview previewVendorInvitation(@PathVariable String token) {
        PricingController.actor();
        return vendors.preview(token);
    }

    @PostMapping("/vendor-invitations/{token}/accept")
    VendorLink acceptVendorInvitation(@PathVariable String token) {
        return vendors.accept(token, PricingController.actor());
    }

    // ── the vendor's own side ──
    @GetMapping("/vendor/profile")
    VendorProfile getVendorProfile() {
        return vendors.profile(PricingController.actor());
    }

    @PatchMapping("/vendor/profile")
    VendorProfile updateVendorProfile(@RequestBody VendorProfile input) {
        return vendors.updateProfile(PricingController.actor(), input);
    }

    @GetMapping("/vendor/firms")
    List<VendorFirm> listVendorFirms() {
        return vendors.firms(PricingController.actor());
    }

    @PatchMapping("/vendor/firms/{vendorLinkId}")
    VendorFirm setSharedPricebook(@PathVariable UUID vendorLinkId, @RequestBody SharedChoice choice) {
        return vendors.share(vendorLinkId, PricingController.actor(), choice == null ? null : choice.sharedPricebookId());
    }

    @DeleteMapping("/vendor/firms/{vendorLinkId}")
    ResponseEntity<Void> leaveFirm(@PathVariable UUID vendorLinkId) {
        vendors.leave(vendorLinkId, PricingController.actor());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/vendor/pricebooks")
    List<Pricebook> listVendorPricebooks() {
        return pricebooks.listVendor(PricingController.actor());
    }

    @PostMapping("/vendor/pricebooks")
    ResponseEntity<Pricebook> createVendorPricebook(@RequestBody PricebookCreate input) {
        return ResponseEntity.status(HttpStatus.CREATED).body(pricebooks.createVendor(PricingController.actor(), input));
    }

    @GetMapping("/vendor/price-search")
    List<PriceSearchResult> searchPricesForVendor(@RequestParam(required = false) String q, @RequestParam(required = false) String unit,
                                                  @RequestParam(required = false) String trade, @RequestParam(required = false) Integer limit) {
        return pricebooks.searchVendor(PricingController.actor(), q, unit, trade, limit);
    }

    @GetMapping("/vendor/price-matches")
    List<PriceMatch> listVendorPriceMatches(@RequestParam(required = false) UUID forOrgId) {
        return matches.listVendor(PricingController.actor(), forOrgId);
    }

    // ── the admin console (platform admins; 404 for anyone else) ──
    @GetMapping("/admin/vendors")
    List<AdminVendor> adminListVendors(@RequestParam(required = false) String cursor, @RequestParam(required = false) Integer limit) {
        return vendors.adminList(PricingController.actor(), cursor, limit);
    }
}
