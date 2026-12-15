package com.boqlet.api.realtime;

import com.boqlet.api.identity.Login;
import com.boqlet.api.mail.EmailUnsubscribes;
import com.boqlet.contract.api.NotificationsApi;
import com.boqlet.contract.model.EmailUnsubscribed;
import com.boqlet.contract.model.ListNotifications200Response;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

@RestController
class NotificationController implements NotificationsApi {
    private final Notifications notifications;
    private final EmailUnsubscribes unsubscribes;

    NotificationController(Notifications notifications, EmailUnsubscribes unsubscribes) {
        this.notifications = notifications;
        this.unsubscribes = unsubscribes;
    }

    /** One-click unsubscribe (RFC 8058) from an emailed link: no session, the signed token says who and what. */
    @Override
    public ResponseEntity<EmailUnsubscribed> unsubscribeEmail(String token) {
        return ResponseEntity.ok(new EmailUnsubscribed(unsubscribes.unsubscribe(token)));
    }

    @Override
    public ResponseEntity<ListNotifications200Response> listNotifications(String cursor, Integer limit, Boolean unread) {
        return ResponseEntity.ok(notifications.list(Login.current().userId(), cursor, limit, Boolean.TRUE.equals(unread)));
    }

    @Override
    public ResponseEntity<Void> markNotificationRead(UUID id) {
        notifications.mark(Login.current().userId(), id);
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<Void> markAllNotificationsRead() {
        notifications.mark(Login.current().userId(), null);
        return ResponseEntity.noContent().build();
    }
}
