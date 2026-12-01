import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOW_SCENARIOS,
  advanceWalkthroughStep,
  computeBezierEdgePath,
  computeFitTransform,
  getFlowBoundingBox,
  getFlowScenario,
  getInitialPositions,
  getOutgoingBranches,
} from './flowBlueprint';

test('all flow scenarios have valid node IDs, connected edges, and valid walkthrough steps', () => {
  assert.equal(FLOW_SCENARIOS.length, 3);
  for (const scenario of FLOW_SCENARIOS) {
    const nodeIds = new Set(scenario.nodes.map((n) => n.id));
    assert.ok(nodeIds.size >= 5, `${scenario.id} should contain at least 5 nodes`);

    for (const edge of scenario.edges) {
      assert.ok(nodeIds.has(edge.from), `${scenario.id}: missing edge.from ${edge.from}`);
      assert.ok(nodeIds.has(edge.to), `${scenario.id}: missing edge.to ${edge.to}`);
      assert.ok(edge.triggerLabel.trim().length > 0, `${scenario.id}: empty triggerLabel`);
    }

    for (const stepId of scenario.walkthroughOrder) {
      assert.ok(nodeIds.has(stepId), `${scenario.id}: missing walkthrough step ${stepId}`);
    }
  }
});

test('computeBezierEdgePath generates clean SVG cubic curves and centered midpoints', () => {
  const horizontal = computeBezierEdgePath({ x: 0, y: 100 }, { x: 400, y: 100 }, 240, 100);
  assert.match(horizontal.d, /^M 240 150 C \d+ 150, \d+ 150, 400 150$/);
  assert.equal(horizontal.labelX, 320);
  assert.equal(horizontal.labelY, 150);

  const vertical = computeBezierEdgePath({ x: 100, y: 0 }, { x: 100, y: 300 }, 240, 100);
  assert.match(vertical.d, /^M 220 100 C 220 \d+, 220 \d+, 220 300$/);
  assert.equal(vertical.labelX, 220);
  assert.equal(vertical.labelY, 200);
});

test('getOutgoingBranches exposes all interactive triage branches from discovery node', () => {
  const sourcing = getFlowScenario('sourcing');
  const branches = getOutgoingBranches(sourcing, 'src_discovery');
  const targets = branches.map((b) => b.targetNode.id).sort();
  assert.deepEqual(targets, ['src_briefing', 'src_dismissed', 'src_pipeline']);
});

test('computeFitTransform scales and centers wide flow graphs inside viewport', () => {
  const sourcing = getFlowScenario('sourcing');
  const bbox = getFlowBoundingBox(getInitialPositions(sourcing));
  const fit = computeFitTransform(bbox, 920, 600, 48);
  assert.ok(fit.scale >= 0.45 && fit.scale <= 1);
  // Leftmost node edge after transform should stay within viewport padding
  const leftEdge = bbox.minX * fit.scale + fit.x;
  assert.ok(leftEdge >= 40, `Expected leftEdge >= 40, got ${leftEdge}`);
});

test('advanceWalkthroughStep navigates forward and backward cleanly', () => {
  const sourcing = getFlowScenario('sourcing');
  assert.equal(advanceWalkthroughStep(sourcing, 'src_onboarding', 'next'), 'src_collector');
  assert.equal(advanceWalkthroughStep(sourcing, 'src_onboarding', 'prev'), 'src_onboarding');
  assert.equal(advanceWalkthroughStep(sourcing, 'src_pipeline', 'next'), 'src_pipeline');
  assert.equal(advanceWalkthroughStep(sourcing, 'src_pipeline', 'prev'), 'src_share');
});
