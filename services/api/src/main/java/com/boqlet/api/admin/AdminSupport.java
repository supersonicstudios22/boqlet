package com.boqlet.api.admin;

import com.boqlet.api.support.Announcements;
import com.boqlet.api.support.SupportMessages;
import com.boqlet.contract.model.Announcement;
import com.boqlet.contract.model.AnnouncementInput;
import com.boqlet.contract.model.PlanRequest;
import com.boqlet.contract.model.SupportMessage;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The support inbox and the announcements as the platform admin handles them (review D-57): each change is
 * audited in its own transaction, with what changed and never the message's or announcement's text.
 */
@Service
class AdminSupport {
    private final SupportMessages messages;
    private final Announcements announcements;
    private final AdminOrganisations audit;
    private final com.boqlet.api.billing.PlanRequests planRequests;
    private final com.boqlet.api.support.ContactMessages contactMessages;

    AdminSupport(SupportMessages messages, Announcements announcements, AdminOrganisations audit,
                 com.boqlet.api.billing.PlanRequests planRequests, com.boqlet.api.support.ContactMessages contactMessages) {
        this.contactMessages = contactMessages;
        this.planRequests = planRequests;
        this.messages = messages;
        this.announcements = announcements;
        this.audit = audit;
    }

    @Transactional
    SupportMessage handle(UUID actor, UUID id, boolean handled) {
        var message = messages.handle(actor, id, handled);
        var data = new LinkedHashMap<String, Object>();
        message.getOrgId().ifPresent(org -> { if (org != null) data.put("orgId", org.toString()); });
        audit.record(actor, null, handled ? "admin.support_handled" : "admin.support_reopened", "support_message", id, data);
        return message;
    }

    /** A contact form message handled (or open again), audited without its text or the sender's address. */
    @Transactional
    com.boqlet.contract.model.ContactMessage handleContact(UUID actor, UUID id, boolean handled) {
        var message = contactMessages.handle(actor, id, handled);
        audit.record(actor, null, handled ? "admin.contact_handled" : "admin.contact_reopened", "contact_message", id,
                Map.of("topic", message.getTopic().getValue()));
        return message;
    }

    /** Review E-25: closes an open plan request with the reason the owner sees, audited on the org. */
    @Transactional
    PlanRequest closePlanRequest(UUID actor, UUID id, String reason) {
        String why = reason == null ? "" : reason.strip();
        if (why.isEmpty() || why.length() > 2000) {
            throw AdminOrganisations.invalid("invalid_body", "Give the owner a reason (up to 2,000 characters).");
        }
        var request = planRequests.close(id, actor, why);
        audit.record(actor, request.getOrgId(), "org.plan_request_closed", "org", request.getOrgId(),
                Map.of("requestId", id.toString(), "planId", request.getPlanId(), "reason", why));
        return request;
    }

    @Transactional
    Announcement create(UUID actor, AnnouncementInput input) {
        var announcement = announcements.create(actor, input);
        audit.record(actor, null, "admin.announcement_created", "announcement", announcement.getId(), window(announcement));
        return announcement;
    }

    @Transactional
    Announcement update(UUID actor, UUID id, AnnouncementInput input) {
        var announcement = announcements.update(id, input);
        audit.record(actor, null, "admin.announcement_updated", "announcement", id, window(announcement));
        return announcement;
    }

    @Transactional
    void delete(UUID actor, UUID id) {
        announcements.delete(id);
        audit.record(actor, null, "admin.announcement_deleted", "announcement", id, Map.of());
    }

    private static Map<String, Object> window(Announcement announcement) {
        return Map.of("level", announcement.getLevel().getValue(), "startsAt", announcement.getStartsAt().toString(),
                "endsAt", announcement.getEndsAt().toString(), "characters", announcement.getText().length());
    }
}
