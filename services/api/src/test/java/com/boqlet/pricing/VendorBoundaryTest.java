package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.ModuleMail;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.IdentityService;
import com.boqlet.api.identity.Mfa;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.Org;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.User;
import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.OfferStore.Invitation;
import com.boqlet.pricing.OfferStore.Request;
import com.boqlet.pricing.PricingApi.OfferLineInput;
import com.boqlet.pricing.PricingApi.OfferSave;
import com.boqlet.pricing.PricingApi.PricebookPatch;
import com.boqlet.pricing.PricingApi.Selection;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.ObjectMapper;

/**
 * The vendor access kind's boundaries (D-62, D-63; P28, BR-46, BR-55), without a database: a vendor is a person with a
 * vendor profile, never an org member; every vendor read goes through the vendor's own id (an invitation, a link or a
 * pricebook of anyone else's is 404); a firm reads a vendor's price list only through an active link that shares it with
 * a firm the reader belongs to (module on), and never changes it; an invitation is accepted only by its own address; a
 * vendor changes an offer only while the request takes offers (BR-45).
 */
class VendorBoundaryTest {
    private final UUID vendor = UUID.randomUUID();
    private final UUID otherVendor = UUID.randomUUID();
    private final UUID member = UUID.randomUUID();
    private final UUID firm = UUID.randomUUID();
    private final UUID invitationId = UUID.randomUUID();
    private final UUID requestId = UUID.randomUUID();
    private final List<Frozen> lines = List.of(new Frozen("k1", "1", "A", List.of(), "Wall", "m2", new BigDecimal("10"), "unchanged"));

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "x", Map.of());
    }

    private static HttpStatus status(Throwable failure) {
        return ((ApiException) failure).status();
    }

    // ───────────────────────────── the access kind ─────────────────────────────

    @Test
    void aPersonWithoutAVendorProfileIsNotFoundInTheVendorArea() {
        var db = mock(JdbcTemplate.class);
        when(db.queryForObject(contains("vendor_profiles"), eq(Boolean.class), any(Object[].class))).thenReturn(false);
        var access = new PricingAccess(mock(OrgAccess.class), mock(BoqAccess.class), mock(EntitlementService.class), mock(PricingSettings.class),
                mock(ProjectAccess.class), db);
        assertThatThrownBy(() -> access.vendor(member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(access.isVendor(null)).isFalse();
    }

    // ───────────────────────────── offers: the vendor's own invitations only ─────────────────────────────

    private Offers offers(PricingAccess access, OfferStore store, Pricebooks pricebooks) {
        return new Offers(access, store, pricebooks, mock(PriceMatches.class), mock(JdbcTemplate.class), new StoredJson(Lenient.mapper()),
                mock(AuditWriter.class), mock(Notifications.class));
    }

    private Request request(String status) {
        return new Request(requestId, firm, UUID.randomUUID(), UUID.randomUUID(), null, null, "Shell", "", null, "", "EUR", null, true,
                new BigDecimal("30"), new Selection(true, null, null, null, null), 0, status, member, OffsetDateTime.now(java.time.ZoneOffset.UTC));
    }

    private Invitation invitation(UUID owner) {
        return new Invitation(invitationId, requestId, UUID.randomUUID(), "viewed", null, null, null, "Acme", "acme@example.com", owner, "active");
    }

    @Test
    void anotherVendorsInvitationIsNotFoundAndTheUnscopedLookupIsNeverUsed() {
        var access = mock(PricingAccess.class);
        var store = mock(OfferStore.class);
        when(store.invitationOf(invitationId, otherVendor)).thenThrow(notFound());
        var service = offers(access, store, mock(Pricebooks.class));
        assertThatThrownBy(() -> service.lines(invitationId, otherVendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.offer(invitationId, otherVendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.submit(invitationId, otherVendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.workbook(invitationId, otherVendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        verify(store, never()).invitation(any());
        verify(store, never()).lines(any(), anyInt());
    }

    @Test
    void theVendorReadsOnlyTheCurrentUpdatesLinesOfTheirOwnInvitation() {
        var access = mock(PricingAccess.class);
        var store = mock(OfferStore.class);
        when(store.invitationOf(invitationId, vendor)).thenReturn(invitation(vendor));
        when(store.request(requestId)).thenReturn(request("open"));
        when(store.lines(requestId, 0)).thenReturn(lines);
        var service = offers(access, store, mock(Pricebooks.class));
        assertThat(service.lines(invitationId, vendor)).extracting(PricingApi.OfferRequestLine::lineKey).containsExactly("k1");
        verify(access).vendor(vendor);
        verify(store, never()).invitation(any());
    }

    @Test
    void aPersonWhoIsNoVendorReachesNoOfferData() {
        var access = mock(PricingAccess.class);
        doThrow(notFound()).when(access).vendor(member);
        var store = mock(OfferStore.class);
        var service = offers(access, store, mock(Pricebooks.class));
        assertThatThrownBy(() -> service.list(member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.get(invitationId, member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        verifyNoInteractions(store);
    }

    @Test
    void afterTheDeadlineOrCloseNoOfferChanges() {
        var access = mock(PricingAccess.class);
        var store = mock(OfferStore.class);
        when(store.invitationOf(invitationId, vendor)).thenReturn(invitation(vendor));
        when(store.request(requestId)).thenReturn(request("closed"));
        when(store.lines(requestId, 0)).thenReturn(lines);
        var service = offers(access, store, mock(Pricebooks.class));
        var save = new OfferSave(List.of(new OfferLineInput("k1", "12", null, null)), null, null, null, null);
        assertThatThrownBy(() -> service.save(invitationId, vendor, save))
                .satisfies(f -> assertThat(((ApiException) f).body().code()).isEqualTo("deadline_passed"));
        assertThatThrownBy(() -> service.submit(invitationId, vendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.CONFLICT));
        verify(store, never()).ensureOffer(any(), anyInt());
    }

    @Test
    void aPickFromAnotherVendorsPricebookIsNotFound() {
        var access = mock(PricingAccess.class);
        var store = mock(OfferStore.class);
        var pricebooks = mock(Pricebooks.class);
        UUID item = UUID.randomUUID();
        when(store.invitationOf(invitationId, vendor)).thenReturn(invitation(vendor));
        when(store.request(requestId)).thenReturn(request("open"));
        when(store.lines(requestId, 0)).thenReturn(lines);
        when(store.ensureOffer(invitationId, 0)).thenReturn(new OfferStore.StoredOffer(UUID.randomUUID(), invitationId, 0, "draft", "", "", null,
                null, "portal", null, null, false, null, null, null));
        when(pricebooks.pickedByVendor(item, vendor)).thenThrow(notFound());
        var service = offers(access, store, pricebooks);
        var save = new OfferSave(List.of(new OfferLineInput("k1", null, item, null)), null, null, null, null);
        assertThatThrownBy(() -> service.save(invitationId, vendor, save)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        verify(store, never()).setLine(any(), any(), any(), any(), any(), anyBoolean(), anyBoolean());
    }

    // ───────────────────────────── vendors: links and invitations ─────────────────────────────

    private Vendors vendors(JdbcTemplate db, PricingAccess access, IdentityService identities, Pricebooks pricebooks) {
        return new Vendors(db, access, identities, pricebooks, mock(AuditWriter.class), mock(ModuleMail.class),
                new VendorTokens("s".repeat(48)), mock(RateLimits.class), mock(Mfa.class), "http://localhost:3000");
    }

    private Vendors.Link link(String status, UUID owner, UUID shared) {
        return new Vendors.Link(UUID.randomUUID(), firm, "acme@example.com", "Acme", "", List.of(), status, owner, shared,
                OffsetDateTime.now(java.time.ZoneOffset.UTC).plusDays(10), OffsetDateTime.now(java.time.ZoneOffset.UTC), null, member, null, null);
    }

    @Test
    @SuppressWarnings("unchecked")
    void anInvitationIsAcceptedOnlyByTheAccountOfItsOwnAddress() {
        var db = mock(JdbcTemplate.class);
        var access = mock(PricingAccess.class);
        var identities = mock(IdentityService.class);
        var invited = link("invited", null, null);
        when(db.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(invited));
        when(db.queryForObject(contains("FOR UPDATE"), eq(UUID.class), any(Object[].class))).thenReturn(invited.id());
        when(access.on(firm)).thenReturn(true);
        when(identities.user(otherVendor)).thenReturn(new User(otherVendor, "someone@else.example", "Someone", "en"));
        var service = vendors(db, access, identities, mock(Pricebooks.class));
        String token = "A".repeat(43);
        assertThatThrownBy(() -> service.accept(token, otherVendor))
                .satisfies(f -> assertThat(((ApiException) f).body().code()).isEqualTo("email_mismatch"));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void aMalformedOrUnknownInvitationTokenIsNotFound() {
        var service = vendors(mock(JdbcTemplate.class), mock(PricingAccess.class), mock(IdentityService.class), mock(Pricebooks.class));
        assertThatThrownBy(() -> service.preview("../../etc")).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    @SuppressWarnings("unchecked")
    void aVendorSharesOnlyTheirOwnPricebook() {
        var db = mock(JdbcTemplate.class);
        var pricebooks = mock(Pricebooks.class);
        var own = link("active", vendor, null);
        when(db.query(contains("vendor_user_id = ?"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(own));
        UUID firmBook = UUID.randomUUID();
        UUID otherVendorsBook = UUID.randomUUID();
        when(pricebooks.book(firmBook)).thenReturn(new Pricebooks.Book(firmBook, firm, null, "Firm list", "EUR"));
        when(pricebooks.book(otherVendorsBook)).thenReturn(new Pricebooks.Book(otherVendorsBook, null, otherVendor, "Their list", "EUR"));
        var service = vendors(db, mock(PricingAccess.class), mock(IdentityService.class), pricebooks);
        assertThatThrownBy(() -> service.share(own.id(), vendor, firmBook)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.share(own.id(), vendor, otherVendorsBook)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void aLinkThatIsNotTheVendorsOwnIsNotFound() {
        var db = mock(JdbcTemplate.class);
        when(db.query(contains("vendor_user_id = ?"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        var service = vendors(db, mock(PricingAccess.class), mock(IdentityService.class), mock(Pricebooks.class));
        assertThatThrownBy(() -> service.leave(UUID.randomUUID(), vendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> service.share(UUID.randomUUID(), vendor, null)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        verify(db, never()).update(anyString(), any(Object[].class));
    }

    // ───────────────────────────── pricebooks: a firm reads a vendor's shared list, never changes it ─────────────────────────────

    private Pricebooks pricebooks(JdbcTemplate db, PricingAccess access) {
        return new Pricebooks(db, new StoredJson(Lenient.mapper()), access, mock(PricingSettings.class), mock(AuditWriter.class),
                mock(ObjectStorage.class), mock(WorkerClient.class));
    }

    @Test
    @SuppressWarnings("unchecked")
    void aVendorsPricebookIsReadByAFirmOnlyThroughAnActiveLinkSharingIt() {
        var db = mock(JdbcTemplate.class);
        var access = mock(PricingAccess.class);
        UUID bookId = UUID.randomUUID();
        var book = new Pricebooks.Book(bookId, null, vendor, "2026 list", "EUR");
        var service = pricebooks(db, access);

        // Not shared with any firm the reader belongs to: 404.
        when(db.query(contains("vendor_links"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        assertThatThrownBy(() -> service.readable(book, member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));

        // Shared with the reader's firm, but the module is off there: 404.
        when(db.query(contains("vendor_links"), any(RowMapper.class), any(Object[].class)))
                .thenReturn(java.util.Collections.singletonList((Object) new Object[] {firm, "Acme"}));
        when(access.on(firm)).thenReturn(false);
        assertThatThrownBy(() -> service.readable(book, member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));

        // Shared and on: read-only, named as the firm names the vendor.
        when(access.on(firm)).thenReturn(true);
        var reader = service.readable(book, member);
        assertThat(reader.readOnly()).isTrue();
        assertThat(reader.ownerName()).isEqualTo("Acme");
    }

    @Test
    @SuppressWarnings("unchecked")
    void aFirmNeverChangesAVendorsPricebookAndAnotherVendorNeverReadsIt() {
        var db = mock(JdbcTemplate.class);
        var access = mock(PricingAccess.class);
        UUID bookId = UUID.randomUUID();
        var book = new Pricebooks.Book(bookId, null, vendor, "2026 list", "EUR");
        when(db.query(contains("FROM pricing.pricebooks WHERE id"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(book));
        when(db.query(contains("vendor_links"), any(RowMapper.class), any(Object[].class))).thenReturn(java.util.Collections.singletonList((Object) new Object[] {firm, "Acme"}));
        when(access.on(firm)).thenReturn(true);
        var service = pricebooks(db, access);
        assertThatThrownBy(() -> service.update(bookId, member, new PricebookPatch("Mine now", null)))
                .satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> service.delete(bookId, member)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.FORBIDDEN));
        verify(db, never()).update(anyString(), any(Object[].class));

        // Another vendor, in no firm the list is shared with: not found.
        when(db.query(contains("vendor_links"), any(RowMapper.class), any(Object[].class))).thenReturn(List.of());
        assertThatThrownBy(() -> service.readable(book, otherVendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void anOrgsPricebookIsReadThroughOrgMembershipOnly() {
        var access = mock(PricingAccess.class);
        when(access.member(firm, vendor)).thenThrow(notFound());
        var org = new Org();
        org.setName("Firm");
        when(access.member(firm, member)).thenReturn(new OrgAccess.MemberOrg(org, OrgRole.MEMBER));
        var service = pricebooks(mock(JdbcTemplate.class), access);
        var book = new Pricebooks.Book(UUID.randomUUID(), firm, null, "Ours", "EUR");
        assertThatThrownBy(() -> service.readable(book, vendor)).satisfies(f -> assertThat(status(f)).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(service.readable(book, member).readOnly()).isFalse();
    }
}
