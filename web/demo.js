/* eslint-env browser */
// The page around the app's own request code. The engine files come from
// web/demo/build.mjs.

const $ = id => document.getElementById(id);
const OWN_TEXT = 'your-text';
const engines = new Map();
let engine = null;
let suggestions = [];
// A visitor can switch companies before an answer or a file arrives. These
// numbers tell which chat and which choice are the latest.
let chat = 0;
let answering = 0;
let choice = 0;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// Shows **bold** and line breaks. Everything else stays plain text.
function richText(text) {
  const box = element('div', '', 'message-text');
  for (const line of text.split('\n')) {
    const row = element('p');
    line.split(/\*\*(.+?)\*\*/g).forEach((part, i) => {
      if (part) row.append(i % 2 ? element('strong', part) : part);
    });
    box.append(row);
  }
  return box;
}

function sourceCard({label, detail, records}) {
  const card = element('div', '', 'source');
  card.append(element('strong', label));
  if (detail) card.append(element('span', detail));
  for (const record of records) {
    const details = element('details');
    details.append(element('summary', record.title), element('p', record.content));
    if (record.checked) details.append(element('p', record.checked, 'demo-hint'));
    if (record.url) {
      const link = element('a', 'Open the source');
      link.href = record.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      details.append(link);
    }
    card.append(details);
  }
  return card;
}

function addMessage(who, content) {
  const message = element('div', '', `message ${who}`);
  message.append(...content);
  $('messages').append(message);
  showLastMessage();
}

// Shows the whole message, or the start of one that is taller than the chat.
function showLastMessage() {
  const list = $('messages');
  const top = list.lastElementChild.offsetTop - list.offsetTop - 12;
  list.scrollTop = Math.min(top, list.scrollHeight - list.clientHeight);
}

function showReplies(replies) {
  $('replies').replaceChildren(
    ...replies.map(({title, value}) => {
      const button = element('button', title);
      button.type = 'button';
      button.addEventListener('click', () => ask(value));
      return button;
    }),
  );
  // The buttons take space from the messages.
  showLastMessage();
}

function showConnection() {
  const online = navigator.onLine;
  $('connection').textContent = online ? 'Online' : 'Offline, still answering';
  $('connection').classList.toggle('offline', !online);
}

function showOutbox() {
  const waiting = engine.outbox();
  $('outbox-panel').hidden = waiting.length === 0;
  $('outbox').replaceChildren(
    ...waiting.map(({label, query, status}) => {
      const row = element('li');
      const state = {
        pending: 'Waiting',
        processing: 'Sending',
        completed: 'Sent',
        failed: 'Failed',
      };
      row.append(element('strong', label), element('span', `"${query}"`));
      row.append(element('em', state[status] ?? status));
      return row;
    }),
  );
}

async function ask(text) {
  const question = text.trim();
  if (!question || !engine || answering === chat) return;
  const asked = chat;
  answering = asked;
  addMessage('user', [element('p', question)]);
  showReplies([]);
  $('question').value = '';
  try {
    const answer = await engine.ask(question);
    if (asked !== chat) return;
    addMessage('bot', [richText(answer.text), sourceCard(answer)]);
    showReplies(answer.replies.length > 0 ? answer.replies : suggestions);
    showOutbox();
  } catch (error) {
    if (asked !== chat) return;
    addMessage('bot', [element('p', `Something went wrong: ${error.message}`)]);
  } finally {
    if (answering === asked) answering = 0;
  }
}

function startChat(replies) {
  chat += 1;
  suggestions = replies;
  $('bot-name').textContent = engine.brand.botName;
  $('brand-name').textContent = engine.brand.name;
  $('chat-header').style.background = engine.theme.primaryDark ?? engine.theme.primary;
  $('messages').replaceChildren();
  addMessage('bot', [richText(engine.welcome)]);
  showReplies(suggestions);
  const saved = engine.recordsDate
    ? ` They were last reviewed on ${new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'long',
        timeZone: 'UTC',
      }).format(new Date(engine.recordsDate))} and can be out of date.`
    : '';
  $(
    'chat-note',
  ).textContent = `Answers come from ${engine.recordCount()} documents in this page.${saved}`;
  showOutbox();
}

function loadScript(name) {
  return new Promise((resolve, reject) => {
    const script = element('script');
    script.src = `demo/dist/${encodeURIComponent(name)}.js`;
    script.onload = () => {
      script.remove();
      resolve(window.airgap);
    };
    script.onerror = () => reject(new Error(`Could not load ${name}. Check the connection.`));
    document.head.append(script);
  });
}

async function loadEngine(name) {
  const loaded = await loadScript(name);
  await loaded.ready;
  // Each company sends its own requests, also while another one is on the page.
  loaded.onConnection(async online => {
    if (!online) return;
    const replies = (await loaded.sendOutbox()).filter(({response}) => response);
    if (engine !== loaded) return;
    for (const {response} of replies) {
      addMessage('bot', [element('p', `Back online. I sent your request: ${response}`)]);
    }
    // An "ok" to that message must not count as the yes to another request.
    const question = loaded.waitingQuestion();
    if (question && replies.length > 0) {
      addMessage('bot', [richText(question.text)]);
      showReplies(question.suggestedReplies);
    }
    showOutbox();
  });
  return loaded;
}

/** False when the visitor chose something else before the file arrived. */
async function openTemplate(name) {
  choice += 1;
  const mine = choice;
  // One engine for each company, because its outbox is in the memory of the page.
  if (!engines.has(name)) {
    const loading = loadEngine(name);
    engines.set(name, loading);
    loading.catch(() => engines.delete(name));
  }
  let loaded;
  try {
    loaded = await engines.get(name);
  } catch (error) {
    if (mine === choice) throw error;
  }
  if (mine !== choice) return false;
  engine = loaded;
  engine.clear();
  document.body.dataset.template = name;
  startChat(engine.quickReplies);
  return true;
}

$('composer').addEventListener('submit', event => {
  event.preventDefault();
  ask($('question').value);
});

$('template').addEventListener('change', async () => {
  if ($('template').value === OWN_TEXT) {
    choice += 1;
    $('own-form').requestSubmit();
    return;
  }
  try {
    if (await openTemplate($('template').value)) $('own-status').textContent = '';
  } catch (error) {
    $('chat-note').textContent = error.message;
  }
});

$('own-form').addEventListener('submit', async event => {
  event.preventDefault();
  const status = $('own-status');
  try {
    const text = $('own-text').value;
    if (!text.trim()) throw new Error('Paste some text first.');
    if (!(await openTemplate(OWN_TEXT))) return;
    const {count, titles} = engine.useOwnText(text);
    startChat(titles.slice(0, 4).map(title => ({title, value: title})));
    $('own-option').hidden = false;
    $('template').value = OWN_TEXT;
    status.textContent = `Ready: ${count} ${
      count === 1 ? 'topic' : 'topics'
    }. Ask a question in the chat.`;
    $('question').focus();
  } catch (error) {
    status.textContent = error.message;
  }
});

addEventListener('online', showConnection);
addEventListener('offline', showConnection);
showConnection();

async function start() {
  const templates = await (await fetch('demo/dist/templates.json')).json();
  $('template').replaceChildren(
    ...templates.map(({name, label, kind}) => {
      const option = element('option', `${label} (${kind})`);
      option.value = name;
      return option;
    }),
  );
  const own = element('option', 'Your own text');
  own.id = 'own-option';
  own.value = OWN_TEXT;
  own.hidden = true;
  $('template').append(own);
  const wanted = new URLSearchParams(location.search).get('template');
  const first = templates.some(({name}) => name === wanted) ? wanted : 'telco';
  $('template').value = first;
  await openTemplate(first);
  // Saves the page, so a reload works offline too.
  if ('serviceWorker' in navigator) await navigator.serviceWorker.register('demo-sw.js');
}

start().catch(error => {
  $('bot-name').textContent = 'Not loaded';
  $('chat-note').textContent = `The demo did not load: ${error.message}`;
});
