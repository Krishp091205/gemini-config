/* ==========================================================================
   KOOKIE HEAD — TaskAnalyzer Unit Tests
   ========================================================================== */

'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { TaskAnalyzer } = require('../task_analyzer');
const { createTask, TASK_TYPE, PRIVACY_LEVEL } = require('../task_manager');

describe('TaskAnalyzer', () => {

  it('should classify code generation intent', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'create a REST API for users' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.task_type, TASK_TYPE.CODE);
    assert.ok(analysis.required_capabilities.includes('code_analysis'));
  });

  it('should classify code fix intent', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'fix the login error in my app' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.task_type, TASK_TYPE.CODE);
  });

  it('should classify file operations', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'organize my downloads folder' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.task_type, TASK_TYPE.FILE);
  });

  it('should classify system operations', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'check my laptop performance' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.task_type, TASK_TYPE.SYSTEM);
  });

  it('should classify conversation intents', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'hello' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.task_type, TASK_TYPE.CONVERSATION);
  });

  it('should assess low complexity', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'hello' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.complexity, 'low');
  });

  it('should assess high complexity', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'build an entire full stack application with authentication and real-time features' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.complexity, 'high');
  });

  it('should determine privacy level from sensitive keywords', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'show me the API key for my service' });
    const analysis = analyzer.analyze(task);

    assert.ok(
      analysis.privacy_level === PRIVACY_LEVEL.SENSITIVE ||
      analysis.privacy_level === PRIVACY_LEVEL.PRIVATE
    );
  });

  it('should set high priority for urgent requests', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'urgent: fix the production server immediately' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.priority, 0); // CRITICAL
  });

  it('should detect code capabilities', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'write a test suite for the API' });
    const analysis = analyzer.analyze(task);

    assert.ok(analysis.required_capabilities.includes('code_analysis'));
    assert.ok(analysis.required_capabilities.includes('testing'));
  });

  it('should require permission for destructive actions', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'delete all files in the folder' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.requires_permission, true);
  });

  it('should support custom intent patterns', () => {
    const analyzer = new TaskAnalyzer();
    analyzer.addIntentPattern('CUSTOM_ACTION', /do custom thing/i);

    const task = createTask({ request: 'do custom thing now' });
    const analysis = analyzer.analyze(task);

    assert.equal(analysis.intent, 'CUSTOM_ACTION');
  });

  it('should return valid analysis structure', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'analyze my project' });
    const analysis = analyzer.analyze(task);

    assert.ok(analysis.intent);
    assert.ok(analysis.task_type);
    assert.ok(analysis.complexity);
    assert.ok(Array.isArray(analysis.required_capabilities));
    assert.ok(analysis.privacy_level);
    assert.ok(typeof analysis.priority === 'number');
    assert.ok(analysis.strategy);
    assert.ok(analysis.model_requirements);
    assert.ok(typeof analysis.estimated_duration_ms === 'number');
    assert.ok(typeof analysis.requires_verification === 'boolean');
    assert.ok(typeof analysis.requires_permission === 'boolean');
  });

  it('should provide stats', () => {
    const analyzer = new TaskAnalyzer();
    const task = createTask({ request: 'test' });
    analyzer.analyze(task);

    const stats = analyzer.stats();
    assert.ok(typeof stats.customPatterns === 'number');
    assert.ok(typeof stats.intentCounts === 'object');
  });
});
