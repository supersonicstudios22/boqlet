package com.boqlet.api.boq;

import com.boqlet.api.identity.Login;
import com.boqlet.contract.api.DecisionsApi;
import com.boqlet.contract.model.*;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

@RestController
class DecisionController implements DecisionsApi {
    private final Decisions decisions;
    private final NameProposalService proposals;
    private final com.boqlet.api.http.RateLimits rates;
    private final AnswerPolicy policy;

    DecisionController(Decisions decisions, NameProposalService proposals, com.boqlet.api.http.RateLimits rates, AnswerPolicy policy) {
        this.decisions = decisions;
        this.proposals = proposals;
        this.rates = rates;
        this.policy = policy;
    }

    @Override
    public ResponseEntity<DecisionProposal> proposeDecision(UUID decision, ProposeDecisionRequest request) {
        return ResponseEntity.status(201).body(policy.propose(decision, actor(), request == null ? null : request.getNote()));
    }

    @Override
    public ResponseEntity<List<Decision>> listDecisionHistory(String question, UUID project) {
        return ResponseEntity.ok(decisions.history(project, actor(), question));
    }

    @Override
    public ResponseEntity<OrgAnswers> listOrgAnswers(UUID org, Boolean conflicts) {
        return ResponseEntity.ok(policy.report(org, actor(), Boolean.TRUE.equals(conflicts)));
    }

    @Override
    public ResponseEntity<List<DecisionProposal>> listDecisionProposals(UUID org, String status) {
        return ResponseEntity.ok(policy.list(org, actor(), status));
    }

    @Override
    public ResponseEntity<DecisionProposal> acceptDecisionProposal(UUID proposal, AcceptDecisionProposalRequest request) {
        return ResponseEntity.ok(policy.accept(proposal, actor(), request == null ? null : request.getDictionaryPresetId()));
    }

    @Override
    public ResponseEntity<DecisionProposal> declineDecisionProposal(UUID proposal, DeclineDecisionProposalRequest request) {
        return ResponseEntity.ok(policy.decline(proposal, actor(), request == null ? null : request.getReason()));
    }

    /** Reviews D-06b/D-07: counted against the engine rpc limit, 60 a minute per person (TF-043). */
    @Override
    public ResponseEntity<NameProposals> proposeNameTerms(UUID project, ProposeNameTermsRequest request) {
        UUID user = actor();
        rates.take("rpc:" + user, 60, java.time.Duration.ofMinutes(1));
        return ResponseEntity.ok(proposals.propose(project, user, request));
    }

    @Override
    public ResponseEntity<List<Decision>> listDecisions(UUID project, String kind) {
        return ResponseEntity.ok(decisions.list(project, actor(), kind));
    }

    @Override
    public ResponseEntity<UpsertDecisions200Response> upsertDecisions(UUID project, UpsertDecisionsRequest request, Boolean dryRun) {
        return ResponseEntity.ok(decisions.save(project, actor(), request, Boolean.TRUE.equals(dryRun)));
    }

    @Override
    public ResponseEntity<Void> clearDecision(UUID id) {
        decisions.clear(id, actor());
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<PresetVersion> promoteDecision(UUID id, PromoteDecisionRequest request) {
        return ResponseEntity.ok(decisions.promote(id, actor(), request.getDictionaryPresetId()));
    }

    private static UUID actor() { return Login.current().userId(); }
}
