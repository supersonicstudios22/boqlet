package com.boqlet.api.billing;

import com.boqlet.api.http.ApiException;
import com.boqlet.api.identity.Login;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.api.BillingApi;
import com.boqlet.contract.model.*;
import java.net.URI;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.util.ContentCachingRequestWrapper;
import org.springframework.web.util.WebUtils;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

@RestController
class BillingController implements BillingApi {
    private final OrgAccess access;
    private final EntitlementService billing;
    private final PaymentProviders providers;
    private final PlanRequests requests;
    private final BillingWebhooks webhooks;

    BillingController(OrgAccess access, EntitlementService billing, PaymentProviders providers, PlanRequests requests,
                      BillingWebhooks webhooks) {
        this.access = access;
        this.billing = billing;
        this.providers = providers;
        this.requests = requests;
        this.webhooks = webhooks;
    }

    @Override
    public ResponseEntity<List<Plan>> listPlans() {
        return ResponseEntity.ok(billing.plans());
    }

    @Override
    public ResponseEntity<EntitlementsResponse> getEntitlements(UUID org) {
        access.require(org, Login.current().userId());
        return ResponseEntity.ok(billing.snapshot(org));
    }

    @Override
    public ResponseEntity<UsageResponse> getUsage(UUID org, String month) {
        OrgAccess.checkRole(access.require(org, Login.current().userId()).role(), OWNER, ADMIN);
        return ResponseEntity.ok(billing.usage(org, month));
    }

    @Override
    public ResponseEntity<String> exportUsageCsv(UUID org, String month) {
        OrgAccess.checkRole(access.require(org, Login.current().userId()).role(), OWNER, ADMIN);
        return billing.usageCsv(org, month).download("usage-" + (month == null ? "current" : month.replaceAll("[^0-9-]", "")) + ".csv");
    }

    @Override
    public ResponseEntity<Subscription> getBilling(UUID org) {
        OrgAccess.checkRole(access.require(org, Login.current().userId()).role(), OWNER);
        return ResponseEntity.ok(billing.subscription(org));
    }

    @Override
    public ResponseEntity<CheckoutResult> createCheckout(UUID org, CreateCheckoutRequest request) {
        UUID actor = Login.current().userId();
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER);
        String returnUrl = returnUrl(request.getReturnUrl());
        // Only a plan customers see can be chosen; a hidden plan is the platform admin's to assign (P57).
        if (billing.plans().stream().noneMatch(plan -> plan.getId().equals(request.getPlanId()))) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The plan was not found.", Map.of());
        }
        if (billing.subscription(org).getPlanId().equals(request.getPlanId())) {
            throw new ApiException(HttpStatus.CONFLICT, "plan_current", "The organisation is on this plan.", Map.of());
        }
        var provider = providers.current();
        String interval = request.getInterval() == null ? "year" : request.getInterval().getValue();
        var page = provider.checkoutUrl(new PaymentProvider.CheckoutIntent(org, request.getPlanId(), actor, returnUrl, interval));
        if (page.isPresent()) return ResponseEntity.ok(new CheckoutResult(CheckoutResult.OutcomeEnum.REDIRECT).url(page.get()));
        var at = requests.record(org, request.getPlanId(), actor, provider.id(), request.getMessage());
        return ResponseEntity.ok(new CheckoutResult(CheckoutResult.OutcomeEnum.REQUESTED).requestedAt(at));
    }

    @Override
    public ResponseEntity<RedirectUrl> createBillingPortal(UUID org, CreateBillingPortalRequest request) {
        OrgAccess.checkRole(access.require(org, Login.current().userId()).role(), OWNER);
        String returnUrl = returnUrl(request.getReturnUrl());
        return providers.current().portalUrl(org, returnUrl).map(url -> ResponseEntity.ok(new RedirectUrl(url)))
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "portal_unavailable",
                        "Billing is managed by the boqlet team: there is no billing portal.", Map.of()));
    }

    @Override
    public ResponseEntity<Void> billingWebhook(String provider, Object body) {
        var adapter = providers.forWebhook(provider);
        if (adapter.isEmpty()) throw refused(provider, "unsupported_provider", "The billing provider does not accept webhooks.");
        // The request as the filters wrapped it (the injected one is a proxy that hides WebhookBodyFilter's wrapper).
        var current = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
        var cached = WebUtils.getNativeRequest(current, ContentCachingRequestWrapper.class);
        byte[] raw = cached == null ? new byte[0] : cached.getContentAsByteArray();
        var headers = new java.util.HashMap<String, String>();
        for (String name : java.util.Collections.list(current.getHeaderNames())) {
            headers.put(name.toLowerCase(java.util.Locale.ROOT), current.getHeader(name));
        }
        PaymentProvider.BillingEvent event;
        try {
            event = adapter.get().parseWebhook(headers, raw);
        } catch (PaymentProvider.InvalidWebhook invalid) {
            throw refused(provider, invalid.code(), invalid.getMessage());
        }
        // An event the provider sends that boqlet doesn't act on: 200, or the provider sends it again for days.
        if (event.isIgnored()) {
            webhooks.ignored(provider, event);
            return ResponseEntity.ok().build();
        }
        if (!webhooks.apply(provider, event)) throw refused(provider, "invalid_event", "The event's organisation or plan does not exist.");
        return ResponseEntity.ok().build();
    }

    private ApiException refused(String provider, String code, String reason) {
        webhooks.rejected(provider, code, reason);
        return new ApiException(HttpStatus.BAD_REQUEST, code, reason, Map.of());
    }

    /** An absolute http(s) URL without credentials, where the provider sends the person back. */
    private static String returnUrl(String url) {
        try {
            URI uri = URI.create(url);
            if (uri.getHost() != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                    && uri.getUserInfo() == null) return url;
        } catch (IllegalArgumentException ignored) {
            // Treat malformed URLs like unsupported schemes.
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "The return URL is invalid.", Map.of());
    }
}
