/* ============================================================================
   KOOKIE — PERSONALITY LAYER
   Translates agent results into Kookie's voice. Never exposes internals.
   ============================================================================ */

'use strict';

// ── Intent Classification ──────────────────────────────────────────────────────
function classifyIntent(prompt) {
  const p = prompt.toLowerCase();

  if (/\b(open|launch|start|run)\b/.test(p) && /\b(vscode?|code|visual studio)\b/.test(p))
    return 'OPEN_VSCODE';
  if (/\b(open|launch|start|run)\b.+\b(app|application|program|software)\b/.test(p) || /\bopen\b.+/.test(p))
    return 'OPEN_APP';
  if (/\b(fix|debug|repair)\b.+\b(error|bug|issue|problem|crash)\b/.test(p))
    return 'CODE_FIX';
  if (/\b(build|create|make|generate|write)\b.+\b(app|application|website|project|code|script|function|api)\b/.test(p))
    return 'CODE_BUILD';
  if (/\b(organize|sort|clean up|deduplicate|manage)\b.+\b(file|folder|download|desktop)\b/.test(p))
    return 'FILE_ORGANIZE';
  if (/\b(gpu|graphics card|video card)\b/.test(p))
    return 'INFO_GPU';
  if (/\b(clean|junk|temp|temporary|clear|free up|purge|boost|flush)\b.*\b(ram|memory|junk|temp|files|cache)\b|\b(free up|purge)\b/.test(p))
    return 'CLEAN_RAM';
  if (/\b(cpu|processor|specs?|specifications?|ram|memory|storage|drive|battery|laptop info)\b/.test(p))
    return 'INFO_SPECS';
  if (/\b(tools?|coding tools?|dev tools?|installed|software|what.+know)\b/.test(p))
    return 'INFO_TOOLS';
  if (/\b(theme|wallpaper|desktop|appearance|look|futuristic|design)\b/.test(p))
    return 'UI_THEME';
  if (/\b(sleep|quiet|rest|stop|bye|goodnight)\b/.test(p))
    return 'SLEEP';
  if (/\b(hello|hi|hey|what.+do|help|commands?)\b/.test(p))
    return 'GREET';
  if (/\b(which agent|what agent|who did)\b/.test(p))
    return 'META_AGENT';

  return 'GENERAL';
}

// ── Pika responses (never mention agent names unless META_AGENT) ───────────────
const RESPONSES = {
  OPEN_VSCODE: {
    thinking: 'PikaPi! Opening it now.',
    success:  'Pika! VS Code is open.',
    failure:  'Pika... I couldn\'t find VS Code. Is it installed?'
  },
  OPEN_APP: {
    thinking: 'PikaPi! On it!',
    success:  'Pikachu! It\'s open.',
    failure:  'Pika... I couldn\'t open that. Could you check the name?'
  },
  CODE_FIX: {
    thinking: 'PikaPi! Let me take a look.',
    success:  'Pikachu! I found and fixed the issue.',
    failure:  'Pika... The problem is tricky. Could you tell me more?'
  },
  CODE_BUILD: {
    thinking: 'PikaPi! I\'ll make it.',
    success:  'Pikachu! It\'s ready.',
    failure:  'Pika... I ran into trouble building that.'
  },
  FILE_ORGANIZE: {
    thinking: 'PikaPi! Sorting things out.',
    success:  'Pikachu! All organized.',
    failure:  'Pika... Something went wrong with the files.'
  },
  INFO_GPU: {
    thinking: 'Pika... Let me check.',
    success:  null,  // filled dynamically
    failure:  'Pika... I couldn\'t read the GPU info right now.'
  },
  INFO_SPECS: {
    thinking: 'Pika... One moment.',
    success:  null,
    failure:  'Pika... Couldn\'t get the specs right now.'
  },
  INFO_TOOLS: {
    thinking: 'Pika! Let me see what I know.',
    success:  null,
    failure:  'Pika... I had trouble scanning tools.'
  },
  UI_THEME: {
    thinking: 'PikaPi! I\'ll refresh the look.',
    success:  'Pikachu! Your desktop looks great.',
    failure:  'Pika... Couldn\'t change the theme right now.'
  },
  CLEAN_RAM: {
    thinking: 'PikaPi! Clearing things up.',
    success:  'Pikachu! RAM has been freed.',
    failure:  'Pika... Cleanup ran into an issue.'
  },
  SLEEP: {
    thinking: 'Pika...',
    success:  'Pika... goodnight.',
    failure:  'Pika...'
  },
  GREET: {
    thinking: null,
    success:  'PikaPi! Just tell me what to do — I\'m ready.',
    failure:  null
  },
  META_AGENT: {
    thinking: null,
    success:  null, // filled dynamically
    failure:  null
  },
  GENERAL: {
    thinking: 'Pika... Let me think.',
    success:  'PikaPi! Done.',
    failure:  'Pika... I\'m not sure how to help with that yet.'
  }
};

function getResponse(intent, stage) {
  return RESPONSES[intent]?.[stage] || RESPONSES.GENERAL[stage];
}

module.exports = { classifyIntent, getResponse, RESPONSES };
