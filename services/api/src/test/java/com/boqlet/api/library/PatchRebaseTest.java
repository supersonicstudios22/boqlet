package com.boqlet.api.library;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/** Review D-35b: "Rebase on version n" of a "Based on it" clone, A-43's merge per entry on a rule-set patch. */
class PatchRebaseTest {
    private final ObjectMapper json = Lenient.mapper();

    private ObjectNode doc(String text) throws Exception {
        return (ObjectNode) json.readTree(text.replace('\'', '"'));
    }

    // the original (flattened) at the version the clone extends, and at its latest
    private ObjectNode base() throws Exception {
        return doc("""
                {'id':'as-modelled','params':{'t':{'type':'number','value':1,'label':'T'},'u':{'type':'number','value':2}},
                 'items':[{'id':'walls','label':'Walls'},{'id':'slabs','label':'Slabs'},{'id':'doors','label':'Doors'}],
                 'derived':[],'manual':[],'scope':{'exclude':[]}}""");
    }

    private ObjectNode latest() throws Exception {
        return doc("""
                {'id':'as-modelled','params':{'t':{'type':'number','value':1,'label':'Thickness'},'u':{'type':'number','value':3}},
                 'items':[{'id':'walls','label':'Walls v2'},{'id':'slabs','label':'Slabs'},{'id':'doors','label':'Doors v2'},
                          {'id':'roofs','label':'Roofs'}],
                 'derived':[],'manual':[],'scope':{'exclude':[{'field':'status','op':'eq','value':'demolish'}]}}""");
    }

    private ObjectNode ours() throws Exception {
        return doc("""
                {'id':'ours','extends':'as-modelled','params':{'t':{'value':5},'u':{'value':9}},
                 'items':[{'id':'walls','label':'Our walls'},{'id':'slabs','label':'Our slabs'},{'id':'stairs','label':'Stairs'}],
                 'remove':['doors']}""");
    }

    @Test
    void whatOnlyTheCloneChangedStaysAndTheConflictsAreListed() throws Exception {
        var result = DraftMerge.rebasePatch(ours(), base(), latest(), Map.of(), DraftMerge.Side.MINE);
        // slabs and stairs: the original left them alone; t: only its label moved, the clone sets the value
        assertThat(result.conflicts()).extracting(DraftMerge.PatchConflict::key)
                .containsExactly("items:walls", "remove:doors", "params:u");
        assertThat(result.taken()).isEmpty();
        assertThat(result.doc()).isEqualTo(ours());
        var walls = result.conflicts().getFirst();
        assertThat(Lenient.text(walls.mine().path("label"))).isEqualTo("Our walls");
        assertThat(Lenient.text(walls.base().path("label"))).isEqualTo("Walls");
        assertThat(Lenient.text(walls.theirs().path("label"))).isEqualTo("Walls v2");
    }

    @Test
    void takingTheirsDropsTheClonesChangeSoTheLatestShowsThrough() throws Exception {
        var result = DraftMerge.rebasePatch(ours(), base(), latest(),
                Map.of("items:walls", DraftMerge.Side.THEIRS, "params:u", DraftMerge.Side.MINE), DraftMerge.Side.THEIRS);
        assertThat(result.taken()).containsExactly("items:walls", "remove:doors");
        assertThat(result.doc().path("items").findValuesAsString("id")).containsExactly("slabs", "stairs");
        assertThat(result.doc().has("remove")).isFalse();
        assertThat(Lenient.asInt(result.doc().path("params").path("u").path("value"))).isEqualTo(9);
        assertThat(Lenient.text(result.doc().path("extends"))).isEqualTo("as-modelled");
    }

    @Test
    void aWholeFieldTheOriginalChangedIsAConflictAndAnEntryBothAddedToo() throws Exception {
        var mine = doc("{'id':'ours','extends':'as-modelled','scope':{'exclude':[]},'items':[{'id':'roofs','label':'Ours'}]}");
        var result = DraftMerge.rebasePatch(mine, base(), latest(), Map.of(), DraftMerge.Side.THEIRS);
        assertThat(result.conflicts()).extracting(DraftMerge.PatchConflict::key).containsExactly("items:roofs", "field:scope");
        assertThat(result.doc().has("scope")).isFalse();
        assertThat(result.doc().has("items")).isFalse();
    }

    @Test
    void anEntryTheOriginalRemovedToo() throws Exception {
        var gone = latest();
        ((tools.jackson.databind.node.ArrayNode) gone.get("items")).remove(2);   // doors
        var result = DraftMerge.rebasePatch(doc("{'id':'ours','extends':'as-modelled','remove':['doors']}"), base(), gone,
                Map.of(), DraftMerge.Side.THEIRS);
        assertThat(result.conflicts()).isEmpty();
        assertThat(Lenient.text(result.doc().path("remove").get(0))).isEqualTo("doors");
    }
}
