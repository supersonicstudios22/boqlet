package com.boqlet.api.identity.sso;

import com.boqlet.api.identity.Login;
import com.boqlet.api.scim.ScimTokens;
import com.boqlet.contract.api.SsoApi;
import com.boqlet.contract.model.OrgDomain;
import com.boqlet.contract.model.OrgDomainCreate;
import com.boqlet.contract.model.ScimTokenCreated;
import com.boqlet.contract.model.ScimTokenInfo;
import com.boqlet.contract.model.SsoConnection;
import com.boqlet.contract.model.SsoConnectionUpdate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/** Review D-51: an org's verified domains, OIDC connection and SCIM token (Settings > Sign-in). */
@RestController
class SsoSettingsController implements SsoApi {
    private final OrgDomains domains;
    private final SsoConnections connections;
    private final ScimTokens tokens;

    SsoSettingsController(OrgDomains domains, SsoConnections connections, ScimTokens tokens) {
        this.domains = domains;
        this.connections = connections;
        this.tokens = tokens;
    }

    @Override
    public ResponseEntity<List<OrgDomain>> listOrgDomains(UUID orgId) {
        return ResponseEntity.ok(domains.list(orgId, actor()));
    }

    @Override
    public ResponseEntity<OrgDomain> addOrgDomain(UUID orgId, OrgDomainCreate request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(domains.add(orgId, actor(), request.getDomain()));
    }

    @Override
    public ResponseEntity<Void> removeOrgDomain(UUID orgId, String domain) {
        domains.remove(orgId, actor(), domain);
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<OrgDomain> verifyOrgDomain(UUID orgId, String domain) {
        return ResponseEntity.ok(domains.verify(orgId, actor(), domain));
    }

    @Override
    public ResponseEntity<SsoConnection> getSsoConnection(UUID orgId) {
        return connections.get(orgId, actor()).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @Override
    public ResponseEntity<SsoConnection> putSsoConnection(UUID orgId, SsoConnectionUpdate request) {
        return ResponseEntity.ok(connections.put(orgId, actor(), request));
    }

    @Override
    public ResponseEntity<Void> deleteSsoConnection(UUID orgId) {
        connections.delete(orgId, actor());
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<ScimTokenInfo> getScimToken(UUID orgId) {
        return tokens.info(orgId, actor()).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @Override
    public ResponseEntity<ScimTokenCreated> createScimToken(UUID orgId) {
        return ResponseEntity.status(HttpStatus.CREATED).header("Cache-Control", "no-store").body(tokens.create(orgId, actor()));
    }

    @Override
    public ResponseEntity<Void> revokeScimToken(UUID orgId) {
        tokens.revoke(orgId, actor());
        return ResponseEntity.noContent().build();
    }

    private static UUID actor() {
        return Login.current().userId();
    }
}
