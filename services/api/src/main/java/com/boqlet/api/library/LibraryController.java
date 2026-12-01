package com.boqlet.api.library;

import com.boqlet.api.identity.Login;
import com.boqlet.api.http.Idempotency;
import com.boqlet.api.http.RateLimits;
import com.boqlet.contract.api.LibraryApi;
import com.boqlet.contract.model.*;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
class LibraryController implements LibraryApi {
    private final Library library;
    private final LibraryFiles files;
    private final LibraryPreview previews;
    private final Idempotency idempotency;
    private final RateLimits rates;
    private final com.boqlet.api.boq.PresetMoves moves;

    LibraryController(Library library, LibraryFiles files, LibraryPreview previews, Idempotency idempotency, RateLimits rates,
                      com.boqlet.api.boq.PresetMoves moves) {
        this.moves = moves;
        this.library = library;
        this.files = files;
        this.previews = previews;
        this.idempotency = idempotency;
        this.rates = rates;
    }

    @Override
    public ResponseEntity<List<Preset>> listPresets(UUID org, PresetKind kind, PresetLayer layer, UUID project, Boolean archived) {
        return ResponseEntity.ok(library.list(org, actor(), kind, layer, project, Boolean.TRUE.equals(archived)));
    }

    @Override
    public ResponseEntity<Preset> createPreset(UUID org, PresetCreate request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(library.create(org, actor(), request));
    }

    @Override
    public ResponseEntity<Preset> getPreset(UUID preset) {
        return ResponseEntity.ok(library.get(preset, actor()));
    }

    @Override
    public ResponseEntity<Preset> updatePreset(UUID preset, UpdatePresetRequest request) {
        return ResponseEntity.ok(library.update(preset, actor(), request));
    }

    @Override
    public ResponseEntity<Preset> archivePreset(UUID preset) {
        return ResponseEntity.ok(library.archive(preset, actor()));
    }

    @Override
    public ResponseEntity<Preset> unarchivePreset(UUID preset) {
        return ResponseEntity.ok(library.unarchive(preset, actor()));
    }

    @Override
    public ResponseEntity<List<PresetUsage>> getPresetUsage(UUID preset) {
        return ResponseEntity.ok(library.usage(preset, actor()));
    }

    @Override
    public ResponseEntity<PresetVersion> getPresetVersion(UUID version) {
        return respond(library.version(version, actor()));
    }

    @Override
    public ResponseEntity<List<PresetVersionInfo>> listPresetVersions(UUID preset) {
        return ResponseEntity.ok(library.versions(preset, actor()));
    }

    @Override
    public ResponseEntity<PresetVersion> saveDraft(UUID preset, SaveDraftRequest request, String ifMatch) {
        return respond(library.save(preset, actor(), request, ifMatch));
    }

    @Override
    public ResponseEntity<Void> discardDraft(UUID preset) {
        library.discard(preset, actor());
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<PresetVersion> publishDraft(UUID preset, PublishDraftRequest request) {
        return ResponseEntity.ok(library.publish(preset, actor(), request.getChangeNote()));
    }

    @Override
    public ResponseEntity<PresetVersion> submitPreset(UUID preset, SubmitPresetRequest request) {
        return ResponseEntity.ok(library.submit(preset, actor(), request.getChangeNote()));
    }

    @Override
    public ResponseEntity<PresetVersion> approvePreset(UUID preset) {
        return ResponseEntity.ok(library.approve(preset, actor()));
    }

    @Override
    public ResponseEntity<PresetVersion> returnPreset(UUID preset, ReturnPresetRequest request) {
        return ResponseEntity.ok(library.sendBack(preset, actor(), request == null ? null : request.getComment()));
    }

    @Override
    public ResponseEntity<MovePresetToLatest200Response> movePresetToLatest(UUID preset, MovePresetToLatestRequest request) {
        return ResponseEntity.ok(moves.move(library.visible(preset, actor()), actor(),
                request != null && Boolean.TRUE.equals(request.getProjectDefaults())));
    }

    @Override
    public ResponseEntity<DraftRebase> getDraftRebase(UUID preset) {
        return ResponseEntity.ok(library.draftRebase(preset, actor()));
    }

    @Override
    public ResponseEntity<PresetVersion> rebaseDraft(UUID preset, RebaseDraftRequest request) {
        return respond(library.rebase(preset, actor(), request));
    }

    @Override
    public ResponseEntity<ParentRebase> getParentRebase(UUID preset) {
        return ResponseEntity.ok(library.parentRebase(preset, actor()));
    }

    @Override
    public ResponseEntity<PresetVersion> rebaseOnParent(UUID preset, RebaseDraftRequest request) {
        return respond(library.rebaseOnParent(preset, actor(), request));
    }

    @Override
    public ResponseEntity<IdRename> renamePresetId(UUID preset, RenamePresetIdRequest request) {
        // one engine call over the org's documents, then a check per document written: the rpc bucket (review D-35b)
        return ResponseEntity.ok(library.renameId(preset, rpcActor(), request));
    }

    @Override
    public ResponseEntity<CheckResponse> checkPreset(CheckPresetRequest request) {
        return ResponseEntity.ok(library.check(request, rpcActor()));
    }

    @Override
    public ResponseEntity<ItemTextSamples> sampleItemTexts(SampleItemTextsRequest request) {
        // A page of codes is one call, made again as an item text is typed: a bucket of its own (review B-13).
        rates.take("rpc-text:" + actor(), 240, Duration.ofMinutes(1));
        return ResponseEntity.ok(library.sampleItemTexts(request));
    }

    @Override
    public ResponseEntity<ParamRename> renamePresetParam(RenamePresetParamRequest request) {
        rpcActor();
        return ResponseEntity.ok(library.renameParam(request));
    }

    @Override
    public ResponseEntity<Job> previewPreset(UUID preset, PreviewPresetRequest request, UUID idempotencyKey) {
        UUID actor = actor();
        return ResponseEntity.accepted().body(idempotency.once(actor, idempotencyKey, 202, Job.class,
                () -> library.get(preset, actor), () -> previews.preview(preset, actor, request)));
    }

    @Override
    public ResponseEntity<List<TermInfo>> listTerms(UUID org, UUID project, String query, String category) {
        return ResponseEntity.ok(library.terms(org, actor(), project, query, category));
    }

    @Override
    public ResponseEntity<Void> downloadPresetTemplate(UUID preset, String source) {
        return ResponseEntity.status(HttpStatus.FOUND).cacheControl(CacheControl.noStore())
                .location(files.template(preset, rpcActor(), source)).build();
    }

    @Override
    public ResponseEntity<TemplateImportResult> importPresetTemplate(UUID preset, MultipartFile file) {
        return ResponseEntity.ok(files.templateImport(preset, rpcActor(), file));
    }

    @Override
    public ResponseEntity<TableReadResponse> readCodeListFile(MultipartFile file) {
        return ResponseEntity.ok(files.codeRead(rpcActor(), file));
    }

    @Override
    public ResponseEntity<CodeListBuildResponse> buildCodeList(CodeListBuildRequest request) {
        rpcActor();
        return ResponseEntity.ok(files.codeBuild(request));
    }

    private static ResponseEntity<PresetVersion> respond(PresetVersion version) {
        return version.getEtag() == null ? ResponseEntity.ok(version) : ResponseEntity.ok().eTag(version.getEtag()).body(version);
    }

    private static UUID actor() {
        return Login.current().userId();
    }

    /**
     * The signed-in user, counted against the engine rpc limit: 60 calls a minute per user (check,
     * template export and import, code-list read and build; security.md "Rate limits", TF-043).
     */
    private UUID rpcActor() {
        UUID user = actor();
        rates.take("rpc:" + user, 60, Duration.ofMinutes(1));
        return user;
    }
}
