package com.boqlet.api.support;

import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.Login;
import com.boqlet.contract.api.SupportApi;
import com.boqlet.contract.model.Announcement;
import com.boqlet.contract.model.SendSupportMessageRequest;
import com.boqlet.contract.model.SupportMessageReceipt;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/** Help from inside the app (review D-57): a message to the support inbox, and the platform's announcements. */
@RestController
class SupportController implements SupportApi {
    private final SupportMessages messages;
    private final Announcements announcements;
    private final RateLimits limits;

    SupportController(SupportMessages messages, Announcements announcements, RateLimits limits) {
        this.messages = messages;
        this.announcements = announcements;
        this.limits = limits;
    }

    @Override
    public ResponseEntity<SupportMessageReceipt> sendSupportMessage(SendSupportMessageRequest request) {
        UUID user = Login.current().userId();
        // Outside the message's transaction, so a refused attempt still counts (RateLimits).
        limits.take("support:" + user, SupportMessages.PER_HOUR, Duration.ofHours(1));
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(messages.send(user, request));
    }

    @Override
    public ResponseEntity<List<Announcement>> listAnnouncements() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(announcements.running(Login.current().userId()));
    }

    @Override
    public ResponseEntity<Void> dismissAnnouncement(UUID announcement) {
        announcements.dismiss(Login.current().userId(), announcement);
        return ResponseEntity.noContent().build();
    }
}
