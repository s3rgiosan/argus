import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markBots, mergeThreads, parseGhDetail, parseGhPr, parseGhReviewAuthors, parseGhThreads, parseGlabDetail, parseGlabMr, prKey } from "../mods/argus-pull-requests/model.js";
import { GH_THREADS_QUERY, GL_DETAIL_QUERY, GL_MR_FIELDS, ghReviewAuthorsArgs } from "../mods/argus-pull-requests/forge.js";
import { BOT_APPROVALS, carryBotApprovers, countedPr, groupOf, normalizePrSettings, reviewLabel, withBotApprovers } from "../mods/argus-pull-requests/board.js";
import { countedDetail, sectionSummaries, shownOrder, verdictOf } from "../mods/argus-pull-requests/detail.js";
import { assembleBoard } from "../mods/argus-pull-requests/board.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const repo = "example-org/example-repo";

const review = (login, state) => ({ author: { login }, state });

function ghRaw(overrides = {}) {
  return {
    number: 7,
    title: "Example title",
    url: `https://github.com/${repo}/pull/7`,
    author: { login: "octo-user" },
    headRefName: "feature/seven",
    baseRefName: "main",
    isDraft: false,
    state: "OPEN",
    reviewDecision: "APPROVED",
    latestReviews: [],
    statusCheckRollup: [],
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    updatedAt: "2026-01-02T00:00:00Z",
    ...overrides,
  };
}

function glNode(overrides = {}) {
  return {
    iid: "9",
    title: "Example title",
    webUrl: "https://gitlab.example.com/example-group/example-project/-/merge_requests/9",
    draft: false,
    state: "opened",
    sourceBranch: "feature/nine",
    targetBranch: "main",
    updatedAt: "2026-01-02T00:00:00Z",
    author: { username: "octo-user" },
    approvedBy: { nodes: [] },
    conflicts: false,
    detailedMergeStatus: "MERGEABLE",
    headPipeline: null,
    targetProject: { fullPath: "example-group/example-project" },
    ...overrides,
  };
}

// Parsing

test("parseGhPr: approvedBy holds the logins whose latest review approves; bots are not known yet", () => {
  const pr = parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED"), review("octo-reviewer", "COMMENTED"), review("octo-bot", "COMMENTED")] }), repo);
  assert.deepEqual(pr.approvedBy, ["octo-bot"]);
  assert.equal(pr.botApprovers, null);
});

test("parseGlabMr: approvedBy and the bots among them come from approvedBy", () => {
  const pr = parseGlabMr(glNode({ approvedBy: { nodes: [{ username: "octo-bot", bot: true }, { username: "octo-user", bot: false }] } }), "gitlab.example.com");
  assert.deepEqual(pr.approvedBy, ["octo-bot", "octo-user"]);
  assert.deepEqual(pr.botApprovers, ["octo-bot"]);
});

test("GitLab queries ask whether approvers and reviewers are bots", () => {
  assert.match(GL_MR_FIELDS, /approvedBy \{ nodes \{ username bot \} \}/);
  assert.match(GL_DETAIL_QUERY, /reviewers \{ nodes \{ username name bot /);
});

test("parseGlabDetail marks bot reviewers", () => {
  const raw = JSON.parse(fixture("pr-glab-detail.json"));
  const node = raw.data.project.mergeRequest;
  node.reviewers.nodes[0].bot = true;
  node.approvedBy.nodes = [{ username: node.reviewers.nodes[0].username, bot: true }];
  const detail = parseGlabDetail(JSON.stringify(raw), "gitlab.example.com");
  assert.equal(detail.reviewers[0].bot, true);
  assert.deepEqual(detail.pr.botApprovers, [node.reviewers.nodes[0].username]);
});

test("the GitHub thread query reads the type of each latest review's author", () => {
  assert.match(GH_THREADS_QUERY, /latestReviews\(first: 100\) \{ nodes \{ state author \{ __typename login \} \} \}/);
});

test("parseGhThreads gives the bot logins among the latest reviews", () => {
  const raw = JSON.parse(fixture("pr-gh-threads.json"));
  raw.data.repository.pullRequest.latestReviews = {
    nodes: [
      { state: "APPROVED", author: { __typename: "Bot", login: "octo-bot" } },
      { state: "APPROVED", author: { __typename: "User", login: "octo-reviewer" } },
    ],
  };
  assert.deepEqual(parseGhThreads(JSON.stringify(raw)).bots, ["octo-bot"]);
  delete raw.data.repository.pullRequest.latestReviews;
  assert.deepEqual(parseGhThreads(JSON.stringify(raw)).bots, []);
});

test("mergeThreads marks bot reviewers and the bot approvers of the pull request", () => {
  const raw = ghRaw({ latestReviews: [review("octo-bot", "APPROVED"), review("octo-reviewer", "COMMENTED")], reviewRequests: [], reviews: [], comments: [], body: "", headRefOid: "abc" });
  const detail = parseGhDetail(JSON.stringify(raw), repo);
  const merged = mergeThreads(detail, { threads: [], truncated: false, names: {}, bots: ["octo-bot"] }, null);
  assert.deepEqual(merged.pr.botApprovers, ["octo-bot"]);
  assert.deepEqual(
    merged.reviewers.map((reviewer) => [reviewer.name, reviewer.bot === true]),
    [
      ["octo-bot", true],
      ["octo-reviewer", false],
    ],
  );
  // A failed thread read leaves the bots unknown.
  assert.equal(mergeThreads(detail, null, "boom").pr.botApprovers, null);
});

test("markBots with no bots known leaves the detail as it is", () => {
  const detail = parseGhDetail(JSON.stringify(ghRaw({ reviewRequests: [], reviews: [], comments: [] })), repo);
  assert.equal(markBots(detail, null), detail);
});

// The GitHub bot read

test("ghReviewAuthorsArgs reads several pull requests in one query, with every value as a variable", () => {
  const prs = [parseGhPr(ghRaw(), repo), parseGhPr(ghRaw({ number: 8 }), "example-org/other-repo")];
  const args = ghReviewAuthorsArgs(prs);
  assert.deepEqual(args.slice(0, 2), ["api", "graphql"]);
  const query = args[3];
  assert.match(query, /^query=query\(\$o0: String!, \$n0: String!, \$k0: Int!, \$o1: String!, \$n1: String!, \$k1: Int!\)/);
  assert.match(query, /p0: repository\(owner: \$o0, name: \$n0\) \{ pullRequest\(number: \$k0\) \{ latestReviews\(first: 100\) \{ nodes \{ state author \{ __typename login \} \} \} \} \}/);
  assert.match(query, /p1: repository/);
  assert.deepEqual(args.slice(4), ["-f", "o0=example-org", "-f", "n0=example-repo", "-F", "k0=7", "-f", "o1=example-org", "-f", "n1=other-repo", "-F", "k1=8"]);
});

test("parseGhReviewAuthors gives the bots whose latest review approves, per pull request; a missing one stays out", () => {
  const prs = [parseGhPr(ghRaw(), repo), parseGhPr(ghRaw({ number: 8 }), repo)];
  const text = JSON.stringify({
    data: {
      p0: {
        pullRequest: {
          latestReviews: {
            nodes: [
              { state: "APPROVED", author: { __typename: "Bot", login: "octo-bot" } },
              { state: "COMMENTED", author: { __typename: "Bot", login: "other-bot" } },
              { state: "APPROVED", author: { __typename: "User", login: "octo-reviewer" } },
            ],
          },
        },
      },
      p1: null,
    },
    errors: [{ message: "Could not resolve to a PullRequest" }],
  });
  assert.deepEqual(parseGhReviewAuthors(text, prs), { [prKey(prs[0])]: ["octo-bot"] });
  assert.throws(() => parseGhReviewAuthors(JSON.stringify({ errors: [{ message: "Bad credentials" }] }), prs), /Bad credentials/);
});

test("carryBotApprovers keeps known bots while the approvers stay the same, and lists the rest to read", () => {
  const approved = parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED")] }), repo);
  const changed = parseGhPr(ghRaw({ number: 8, latestReviews: [review("octo-bot", "APPROVED"), review("octo-reviewer", "APPROVED")] }), repo);
  const none = parseGhPr(ghRaw({ number: 9, reviewDecision: "REVIEW_REQUIRED" }), repo);
  const gitLab = parseGlabMr(glNode({ approvedBy: { nodes: [{ username: "octo-bot", bot: true }] } }), "gitlab.example.com");
  const previous = [
    { ...approved, botApprovers: ["octo-bot"] },
    { ...changed, approvedBy: ["octo-bot"], botApprovers: ["octo-bot"] },
  ];
  const { prs, wanted } = carryBotApprovers([approved, changed, none, gitLab], previous);
  assert.deepEqual(prs[0].botApprovers, ["octo-bot"]);
  assert.equal(prs[1].botApprovers, null);
  assert.deepEqual(prs[2].botApprovers, []);
  assert.deepEqual(prs[3].botApprovers, ["octo-bot"]);
  assert.deepEqual(wanted.map(prKey), [prKey(changed)]);
});

test("withBotApprovers fills the read bots; an unread pull request stays unknown", () => {
  const a = parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED")] }), repo);
  const b = parseGhPr(ghRaw({ number: 8, latestReviews: [review("octo-reviewer", "APPROVED")] }), repo);
  const [filledA, filledB] = withBotApprovers([a, b], { [prKey(a)]: ["octo-bot"] });
  assert.deepEqual(filledA.botApprovers, ["octo-bot"]);
  assert.equal(filledB.botApprovers, null);
});

// Counting

test("normalizePrSettings ignores bot approvals by default", () => {
  assert.deepEqual(BOT_APPROVALS, ["ignore", "count"]);
  assert.equal(normalizePrSettings(null).botApprovals, "ignore");
  assert.equal(normalizePrSettings({ botApprovals: "count" }).botApprovals, "count");
  assert.equal(normalizePrSettings({ botApprovals: "maybe" }).botApprovals, "ignore");
  assert.equal(normalizePrSettings({ conversation: "newest" }).conversation, "newest");
});

test("countedPr: approvals from bots alone leave a GitHub pull request waiting for review", () => {
  const pr = { ...parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED")] }), repo), botApprovers: ["octo-bot"] };
  const counted = countedPr(pr, true);
  assert.equal(counted.reviewDecision, "review_required");
  assert.equal(groupOf(counted), "waiting");
  assert.equal(reviewLabel(counted.reviewDecision), "review required");
  assert.equal(countedPr(pr, false), pr);
});

test("countedPr: a GitLab merge request approved by bots alone has no decision", () => {
  const pr = parseGlabMr(glNode({ approvedBy: { nodes: [{ username: "octo-bot", bot: true }] } }), "gitlab.example.com");
  assert.equal(pr.reviewDecision, "approved");
  assert.equal(countedPr(pr, true).reviewDecision, null);
});

test("countedPr keeps a human approval, unknown bots and other decisions", () => {
  const mixed = { ...parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED"), review("octo-reviewer", "APPROVED")] }), repo), botApprovers: ["octo-bot"] };
  assert.equal(countedPr(mixed, true), mixed);
  const unknown = parseGhPr(ghRaw({ latestReviews: [review("octo-bot", "APPROVED")] }), repo);
  assert.equal(countedPr(unknown, true), unknown);
  const required = { ...parseGhPr(ghRaw({ reviewDecision: "REVIEW_REQUIRED", latestReviews: [review("octo-bot", "APPROVED")] }), repo), botApprovers: ["octo-bot"] };
  assert.equal(countedPr(required, true), required);
  // A board kept from an older version has neither field.
  const old = { ...unknown };
  delete old.approvedBy;
  delete old.botApprovers;
  assert.equal(countedPr(old, true), old);
});

test("shownOrder groups the pull requests as counted", () => {
  const botOnly = { ...parseGhPr(ghRaw({ number: 1, latestReviews: [review("octo-bot", "APPROVED")] }), repo), botApprovers: ["octo-bot"] };
  const human = { ...parseGhPr(ghRaw({ number: 2, updatedAt: "2026-01-01T00:00:00Z", latestReviews: [review("octo-reviewer", "APPROVED")] }), repo), botApprovers: [] };
  const board = assembleBoard({ projects: [], folders: [], needsReview: [botOnly, human], mine: [], projectPrs: {}, notes: [], readAt: 1 });
  const scope = { show: "needsReview", where: "all" };
  assert.deepEqual(shownOrder(board, scope, null, false), [prKey(botOnly), prKey(human)]);
  assert.deepEqual(shownOrder(board, scope, null, true), [prKey(human), prKey(botOnly)]);
});

test("countedDetail: a bot approval stays listed, marked ignored, and leaves the verdict and the count", () => {
  const raw = ghRaw({ latestReviews: [review("octo-bot", "APPROVED")], reviewRequests: [], reviews: [], comments: [], body: "", headRefOid: "abc" });
  const detail = mergeThreads(parseGhDetail(JSON.stringify(raw), repo), { threads: [], truncated: false, names: {}, bots: ["octo-bot"] }, null);
  assert.match(verdictOf(detail).reasons, /approved by octo-bot/);
  const counted = countedDetail(detail, true);
  assert.equal(counted.reviewers[0].ignored, true);
  assert.equal(counted.reviewers[0].state, "approved");
  assert.equal(counted.pr.reviewDecision, "review_required");
  const verdict = verdictOf(counted);
  assert.equal(verdict.group, "waiting");
  assert.doesNotMatch(verdict.reasons, /approved/);
  assert.match(verdict.reasons, /review required/);
  assert.equal(sectionSummaries(counted, [], false).reviews, "none yet");
  assert.equal(countedDetail(detail, false), detail);
});

test("countedDetail: beside a human approval, only the human is named", () => {
  const raw = ghRaw({ latestReviews: [review("octo-bot", "APPROVED"), review("octo-reviewer", "APPROVED")], reviewRequests: [], reviews: [], comments: [], body: "", headRefOid: "abc" });
  const detail = mergeThreads(parseGhDetail(JSON.stringify(raw), repo), { threads: [], truncated: false, names: {}, bots: ["octo-bot"] }, null);
  const counted = countedDetail(detail, true);
  assert.match(verdictOf(counted).reasons, /approved by octo-reviewer$|approved by octo-reviewer ·/);
  assert.doesNotMatch(verdictOf(counted).reasons, /octo-bot/);
  assert.equal(sectionSummaries(counted, [], false).reviews, "1 approved");
});
