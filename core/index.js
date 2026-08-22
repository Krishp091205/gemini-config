'use strict';

const { EventBus } = require('./bus/event-bus');
const { ConfigManager } = require('./config/config-manager');
const { MemoryManager } = require('./memory/memory-manager');
const { PermissionManager } = require('./security/permission-manager');
const { SecurityManager } = require('./security/security-manager');
const { IdentityManager } = require('./identity/identity-manager');
const { PersonalityMode, ResponseStyle, WakeWordBehavior,
  AnimationEngine, NotificationHub } = require('./identity/subsystems');
const { ModelRouter } = require('./models/model-router');
const { ToolRegistry } = require('./tools/tool-registry');
const { AgentManager } = require('./agents/agent-manager');
const { Scheduler } = require('./system/scheduler');
const { DeviceManager } = require('./system/device-manager');
const { VoiceManager } = require('./io/voice-manager');
const { OrbRenderer } = require('./io/orb-renderer');
const { UIManager } = require('./io/ui-manager');
const { MainBrain } = require('./main-brain');

function createSystem({ settingsPath, memoryFile, silent = false } = {}) {
  const bus = new EventBus();
  const config = new ConfigManager({ bus, settingsPath });
  const memory = new MemoryManager({
    bus,
    file: memoryFile ?? config.get('memory.file'),
  });
  const permissions = new PermissionManager({ bus });
  const security = new SecurityManager({ bus });
  const identity = new IdentityManager({
    bus,
    memory,
    defaultPersona: config.get('system.defaultPersona', 'kookie'),
  });
  const router = new ModelRouter({ bus, config });
  const tools = new ToolRegistry({ bus, permissions, security });
  const agents = new AgentManager({ bus });
  const scheduler = new Scheduler({ bus, memory });
  const devices = new DeviceManager({ bus, config });
  devices.registerDevice({
    id: 'laptop',
    kind: 'laptop',
    baseUrl: config.get('deviceBridge.baseUrl', ''),
  });
  const voice = new VoiceManager({ bus, config });
  const orb = new OrbRenderer({ bus, identity });
  const ui = new UIManager({ bus, security, identity });
  const personality = new PersonalityMode({ bus });
  const responseStyle = new ResponseStyle({ bus });
  const wakeWord = new WakeWordBehavior({ bus });
  const animations = new AnimationEngine({ bus });
  const notifications = new NotificationHub({ bus });
  const brain = new MainBrain({ bus });

  for (const c of [config, memory, permissions, security, identity, router,
    tools, agents, scheduler, devices, voice, orb, ui,
    personality, responseStyle, wakeWord, animations, notifications]) {
    brain.attach(c);
  }

  if (!silent) {
    bus.any(({ topic }) => {
      if (process.env.CORE_DEBUG === '1') {
        process.stdout.write(`[bus] ${topic}\n`);
      }
    });
  }

  agents.register({
    id: 'general',
    description: 'default conversational specialist',
    systemPrompt: 'Answer concisely. You are part of kookie-os; one identity only.',
    tools: [],
  });

  tools.register({
    name: 'sys.time',
    description: 'current local time',
    handler: () => new Date().toLocaleTimeString(),
  });
  tools.register({
    name: 'sys.echo',
    description: 'echo back text',
    permission: 'tools:invoke',
    handler: ({ text }) => String(text ?? ''),
  });

  return {
    bus, config, memory, permissions, security, identity, router,
    tools, agents, scheduler, devices, voice, orb, ui, brain,
    personality, responseStyle, wakeWord, animations, notifications,
    async start() {
      bus.emit('system:ready', brain.health(), { source: 'boot' });
      return this;
    },
    shutdown() {
      scheduler.stop();
      bus.emit('system:shutdown', {}, { source: 'boot' });
    },
  };
}

module.exports = { createSystem };

if (require.main === module) {
  const sys = createSystem();
  sys.start();
  const health = sys.brain.health();
  console.log(JSON.stringify(health, null, 2));
  sys.shutdown();
}
