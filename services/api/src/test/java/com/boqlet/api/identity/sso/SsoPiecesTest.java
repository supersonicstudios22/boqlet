package com.boqlet.api.identity.sso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Review D-51: the small pieces of SSO that need no database (runs without Docker). */
class SsoPiecesTest {
    @Test
    void theClientSecretIsSealedPerOrgAndOpensOnlyThere() {
        var box = new SecretBox("a signing secret of at least thirty-two bytes");
        UUID org = UUID.randomUUID();
        String sealed = box.seal(org, "s3cret value");
        assertThat(sealed).startsWith("v1.").doesNotContain("s3cret");
        assertThat(box.seal(org, "s3cret value")).isNotEqualTo(sealed);
        assertThat(box.open(org, sealed)).isEqualTo("s3cret value");
        // Copied to another org's row, or read with another signing secret: unreadable.
        assertThatThrownBy(() -> box.open(UUID.randomUUID(), sealed)).isInstanceOfSatisfying(ApiException.class,
                failure -> assertThat(failure.body().code()).isEqualTo("sso_secret_unreadable"));
        assertThatThrownBy(() -> new SecretBox("another signing secret of 32+ bytes!").open(org, sealed))
                .isInstanceOf(ApiException.class);
        // Without a signing secret nothing is stored: 503 sso_unavailable.
        assertThatThrownBy(() -> new SecretBox("short").seal(org, "x")).isInstanceOfSatisfying(ApiException.class,
                failure -> assertThat(failure.body().code()).isEqualTo("sso_unavailable"));
    }

    @Test
    void domainsAreNormalisedAndCheckedAsNames() {
        assertThat(OrgDomains.normalize(" Corp.Example.COM. ")).isEqualTo("corp.example.com");
        assertThat(OrgDomains.normalize("bücher.example")).isEqualTo("xn--bcher-kva.example");
        for (String bad : new String[] {"", "localhost", "a@b.com", "https://corp.com", "corp..com", "-corp.com", "corp.com/x"}) {
            assertThatThrownBy(() -> OrgDomains.normalize(bad)).as(bad).isInstanceOfSatisfying(ApiException.class,
                    failure -> assertThat(failure.body().code()).isEqualTo("invalid_domain"));
        }
        assertThat(OrgDomains.domainOf("Ana@Corp.Example.com")).isEqualTo("corp.example.com");
        assertThat(OrgDomains.domainOf("no-at-sign")).isNull();
    }

    @Test
    void txtRecordsAreReadAsTheirJoinedStrings() {
        assertThat(DnsDomainVerifier.unquote("\"boqlet-domain-verification=abc\"")).isEqualTo("boqlet-domain-verification=abc");
        assertThat(DnsDomainVerifier.unquote("\"boqlet-domain-\" \"verification=abc\"")).isEqualTo("boqlet-domain-verification=abc");
        assertThat(DnsDomainVerifier.unquote("boqlet-domain-verification=abc")).isEqualTo("boqlet-domain-verification=abc");
    }

    @Test
    void aProviderNameIsKeptToTheNameRule() {
        assertThat(SsoSignIn.name("  Ana Example ", "ana@corp.test")).isEqualTo("Ana Example");
        assertThat(SsoSignIn.name(null, "ana@corp.test")).isEqualTo("ana@corp.test");
        assertThat(SsoSignIn.name("abc" + (char) 0x202E + "txt.exe", "ana@corp.test")).isEqualTo("ana@corp.test");
        assertThat(SsoSignIn.name("x".repeat(200), "ana@corp.test")).hasSize(120);
    }
}
