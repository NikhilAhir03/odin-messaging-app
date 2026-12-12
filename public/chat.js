// Keeps an open conversation up to date and sends messages without reloading the page
const thread = document.querySelector('#thread');

if (thread) {
  const username = thread.dataset.username;
  const composer = document.querySelector('#composer');
  const input = document.querySelector('#message-body');
  const error = document.querySelector('#composer-error');
  const emptyNote = document.querySelector('#no-messages');
  const status = document.querySelector('#other-status');
  const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const shown = new Set([...thread.children].map((item) => Number(item.dataset.id)));
  let lastId = Number(thread.dataset.lastId);

  const scrollToEnd = () => {
    thread.scrollTop = thread.scrollHeight;
  };

  // Times from the server are in UTC. Show them in the reader's own time zone.
  for (const time of thread.querySelectorAll('time')) {
    time.textContent = timeFormat.format(new Date(time.dateTime));
  }

  function addMessage(message) {
    if (shown.has(message.id)) return;
    shown.add(message.id);
    lastId = Math.max(lastId, message.id);

    const item = document.createElement('li');
    item.className = message.mine ? 'bubble mine' : 'bubble';
    item.dataset.id = message.id;
    const body = document.createElement('p');
    body.textContent = message.body;
    const time = document.createElement('time');
    time.dateTime = message.createdAt;
    time.textContent = timeFormat.format(new Date(message.createdAt));
    item.append(body, time);
    thread.append(item);
    emptyNote.hidden = true;
    scrollToEnd();
  }

  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...options.headers } });
    if (response.status === 401) {
      window.location.href = '/log-in';
      throw new Error('Log in first.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || 'Something went wrong. Please try again.');
    return data;
  }

  async function checkForMessages() {
    try {
      const data = await request(`/messages/${username}/new?after=${lastId}`);
      data.messages.forEach(addMessage);
      status.textContent = data.online ? 'Online' : 'Offline';
    } catch {
      // The next check will try again
    }
  }

  composer.addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const data = await request(composer.action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: input.value }),
      });
      addMessage(data.message);
      input.value = '';
      error.hidden = true;
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    }
    input.focus();
  });

  // Enter sends the message, Shift+Enter starts a new line
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      composer.requestSubmit();
    }
  });

  scrollToEnd();
  setInterval(checkForMessages, 4000);
}
