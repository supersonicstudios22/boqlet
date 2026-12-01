package com.boqlet.api.scim;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.node.BooleanNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** Review D-51: SCIM request parsing as Entra ID and Okta send it (runs without Docker). */
class ScimParsingTest {
    @Test
    void filtersAreEqualityOnTheSupportedAttributes() {
        var filter = Scim.filter("userName eq \"Ana@Corp.test\"", Set.of("username", "externalid"));
        assertThat(filter.attribute()).isEqualTo("username");
        assertThat(filter.value()).isEqualTo("Ana@Corp.test");
        assertThat(Scim.filter("  externalId EQ \"a \\\"quoted\\\" id\" ", Set.of("username", "externalid")).value())
                .isEqualTo("a \"quoted\" id");
        assertThat(Scim.filter(null, Set.of("username"))).isNull();
        assertThat(Scim.filter(" ", Set.of("username"))).isNull();
        for (String unsupported : new String[] {"title eq \"x\"", "userName co \"x\"", "userName eq x", "userName eq \"a\" and active eq true"}) {
            assertThatThrownBy(() -> Scim.filter(unsupported, Set.of("username"))).as(unsupported)
                    .isInstanceOfSatisfying(Scim.Failure.class, failure -> assertThat(failure.scimType).isEqualTo("invalidFilter"));
        }
    }

    @Test
    void activeIsABooleanOrEntraIdsString() {
        assertThat(Scim.bool(BooleanNode.FALSE)).isFalse();
        assertThat(Scim.bool(TextNode.valueOf("False"))).isFalse();
        assertThat(Scim.bool(TextNode.valueOf("True"))).isTrue();
        assertThatThrownBy(() -> Scim.bool(TextNode.valueOf("maybe"))).isInstanceOf(Scim.Failure.class);
    }

    @Test
    void pathsDropTheCoreSchemaPrefix() {
        assertThat(Scim.path("urn:ietf:params:scim:schemas:core:2.0:User:name.givenName", Scim.USER)).isEqualTo("name.givenname");
        assertThat(Scim.path("active", Scim.USER)).isEqualTo("active");
        assertThat(Scim.path("urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department", Scim.USER))
                .startsWith("urn:ietf:params:scim:schemas:extension");
    }

    @Test
    void namesKeepTheNameRule() {
        assertThat(Scim.text(TextNode.valueOf(" Ben Bauer "), "displayName", 120, true)).isEqualTo("Ben Bauer");
        assertThatThrownBy(() -> Scim.text(TextNode.valueOf("abc" + (char) 0x202E + "txt"), "displayName", 120, true)).isInstanceOf(Scim.Failure.class);
        assertThatThrownBy(() -> Scim.text(TextNode.valueOf("x".repeat(121)), "displayName", 120, true)).isInstanceOf(Scim.Failure.class);
    }
}
