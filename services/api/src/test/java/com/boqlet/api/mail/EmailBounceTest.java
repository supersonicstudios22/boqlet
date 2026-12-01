package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.mail.Address;
import jakarta.mail.MessagingException;
import jakarta.mail.SendFailedException;
import jakarta.mail.internet.AddressException;
import jakarta.mail.internet.InternetAddress;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mail.MailAuthenticationException;
import org.springframework.mail.MailParseException;
import org.springframework.mail.MailSendException;

/** Review D-57: an email the SMTP server refused for good is a bounce (counted, not retried); anything else is retried. */
class EmailBounceTest {
    private static final Address[] NONE = new Address[0];

    private static MailSendException failed(Exception cause) {
        return new MailSendException(Map.of(new Object(), cause));
    }

    /** A nested reply as JavaMail's SMTP transport chains it: an AddressException subclass carrying the server's line. */
    private static class SmtpAddressFailed extends AddressException {
        SmtpAddressFailed(String reply) { super(reply); }
    }

    @Test
    void aRecipientRefusedWithA5xxReplyIsABounceWithTheReply() throws Exception {
        var refused = new SendFailedException("Invalid Addresses", new SmtpAddressFailed("550 5.1.1 <nobody@example.com>: User unknown"),
                NONE, NONE, new Address[] {new InternetAddress("nobody@example.com")});
        assertThat(EmailDelivery.bounce(failed(refused))).isEqualTo("550 5.1.1 <nobody@example.com>: User unknown");
    }

    @Test
    void aRecipientRefusedWithoutAReplyLineIsStillABounce() throws Exception {
        var refused = new SendFailedException("Invalid Addresses", null, NONE, NONE, new Address[] {new InternetAddress("nobody@example.com")});
        assertThat(EmailDelivery.bounce(failed(refused))).isEqualTo("recipient refused");
    }

    @Test
    void a5xxReplyToTheMessageIsABounce() {
        assertThat(EmailDelivery.bounce(failed(new SendFailedException("554 5.7.1 Message rejected as spam\n"))))
                .isEqualTo("554 5.7.1 Message rejected as spam");
    }

    @Test
    void anAddressThatIsNoAddressIsABounce() {
        assertThat(EmailDelivery.bounce(new MailParseException(new AddressException("Missing final '@domain'")))).isEqualTo("invalid address");
    }

    @Test
    void temporaryFailuresAreRetried() throws Exception {
        // 4xx: the address is valid but unsent (greylisting, a full queue).
        var later = new SendFailedException("Invalid Addresses", new SmtpAddressFailed("451 4.7.1 Try again later"),
                NONE, new Address[] {new InternetAddress("someone@example.com")}, NONE);
        assertThat(EmailDelivery.bounce(failed(later))).isNull();
        assertThat(EmailDelivery.bounce(new MailSendException("Mail server connection failed", new MessagingException("Connection refused")))).isNull();
        assertThat(EmailDelivery.bounce(new MailAuthenticationException("535 5.7.8 Authentication failed"))).isNull();
        assertThat(EmailDelivery.bounce(new IllegalArgumentException("Bad template"))).isNull();
    }

    @Test
    void aLongReplyIsCutToTwoHundredCharacters() {
        String reply = "550 " + "x".repeat(300);
        assertThat(EmailDelivery.bounce(failed(new SendFailedException(reply)))).hasSize(200).startsWith("550 x");
    }
}
