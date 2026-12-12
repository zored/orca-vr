import type { Target, Snapshot } from './types';
import { attentionMark } from './types';
import { SpatialScene, type Layout, type SceneNode } from './scene';
import { prepareVoice, type Language } from './dictation';
import { enterVrChat } from './hand-chat';
import type { ChatApi } from './hand-panel';
import './style.css';

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error('Нет элемента: ' + id);
  return node as T;
}

type Group = { key: string; name: string; kind: Target['kind']; targets: Target[] };
type Outcome = { state: 'pending' | 'success' | 'error'; message: string };
const search = element<HTMLInputElement>('search');
const directory = element('groups');
const refreshButton = element<HTMLButtonElement>('refresh');
const continueButton = element<HTMLButtonElement>('continue');
const viewButton = element<HTMLButtonElement>('view-mode');
const collapsed = new Set<string>();
let snapshot: Snapshot | null = null;
let groups: Group[] = [];
let selectedId: string | null = null;
let layout: Layout = 'front';
let walking = false;
let loading = false;
let loadError = '';
let selectionNotice = '';
const outcomes = new Map<string, Outcome>();
let scene: SpatialScene | undefined;
let mapError = '';

const keyOf = (target: Target) => target.groupKey || JSON.stringify([target.kind, target.group]);
const groupKind = (kind: Target['kind']) => kind === 'agent' ? 'Воркспейс' : 'Бот';
const targetKind = (kind: Target['kind']) => kind === 'agent' ? 'Агент' : 'Чат';
const titleOf = (target: Target) => target.title.trim() || 'Без названия';
const currentTarget = () => snapshot?.targets.find(target => target.id === selectedId);
const stateNames: Record<string, string> = {
  waiting: 'Ждёт ответа', blocked: 'Нужно разрешение', working: 'Работает', done: 'Ход закончен',
  open: 'Чат открыт', closed: 'Чат закрыт', paused: 'На паузе',
};

function groupAttention(group: Group) {
  return [...new Set(group.targets.map(target => attentionMark(target.state)))].sort().join('');
}

function unavailableMap() {
  if (walking) setWalking(false);
  mapError = '3D-сцена недоступна. Выберите объект в каталоге.';
  renderMap();
}
try {
  scene = new SpatialScene(element('viewport'), element('labels'), selectTarget);
  element('viewport').querySelector('canvas')!.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    unavailableMap();
  });
  element('viewport').querySelector('canvas')!.addEventListener('webglcontextrestored', () => {
    mapError = '';
    renderMap();
  });
} catch (error) {
  console.error('Не удалось создать 3D-сцену', error);
  unavailableMap();
}

function regroup() {
  const grouped = new Map<string, Group>();
  const query = search.value.trim().toLocaleLowerCase('ru');
  for (const target of snapshot?.targets ?? []) {
    const name = target.group.trim() || 'Без группы';
    if (query && !(name + ' ' + titleOf(target)).toLocaleLowerCase('ru').includes(query)) continue;
    const key = keyOf(target);
    const group = grouped.get(key) ?? { key, name, kind: target.kind, targets: [] };
    group.targets.push(target);
    grouped.set(key, group);
  }
  groups = [...grouped.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  for (const group of groups) {
    group.targets.sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }
  if (!groups.some(group => group.targets.some(target => target.id === selectedId))) selectedId = null;
}

function toggleGroup(key: string) {
  if (collapsed.has(key)) collapsed.delete(key);
  else {
    collapsed.add(key);
    const selected = currentTarget();
    if (selected && keyOf(selected) === key) selectedId = null;
  }
  selectionNotice = '';
  render();
}

function selectTarget(id: string) {
  if (collapsed.has(id)) {
    toggleGroup(id);
    return;
  }
  selectedId = id;
  selectionNotice = '';
  render();
}

function button(label: string, className: string, action: () => void) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = className;
  item.addEventListener('click', action);
  const name = document.createElement('span');
  name.className = 'item-name';
  name.textContent = item.title = label;
  item.append(name);
  return item;
}

function renderDirectory() {
  const focus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.focus : undefined;
  const content = document.createDocumentFragment();
  let restoreFocus: HTMLButtonElement | undefined;
  for (const group of groups) {
    const open = !collapsed.has(group.key);
    const item = button(group.name, 'group ' + group.kind, () => toggleGroup(group.key));
    item.title = (open ? 'Свернуть: ' : 'Развернуть: ') + group.name;
    item.dataset.focus = 'g:' + group.key;
    item.setAttribute('aria-label', groupKind(group.kind) + ': ' + group.name + ', объектов: ' + group.targets.length);
    item.setAttribute('aria-expanded', String(open));
    if (!open) item.dataset.attention = groupAttention(group);
    const icon = document.createElement('span');
    icon.className = 'group-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = open ? '▾' : '▸';
    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = String(group.targets.length);
    item.prepend(icon);
    item.append(count);
    content.append(item);
    if (focus === item.dataset.focus) restoreFocus = item;
    if (!open) continue;
    const children = document.createElement('div');
    children.className = 'children';
    for (const target of group.targets) {
      const child = button(titleOf(target), 'target', () => selectTarget(target.id));
      child.dataset.focus = 't:' + target.id;
      child.setAttribute('aria-pressed', String(selectedId === target.id));
      child.dataset.attention = attentionMark(target.state);
      if (child.dataset.attention) child.setAttribute('aria-label', titleOf(target) + ': ' + stateNames[target.state]);
      children.append(child);
      if (focus === child.dataset.focus) restoreFocus = child;
    }
    content.append(children);
  }
  if (!groups.length) {
    const empty = document.createElement('p');
    empty.className = 'empty';
    empty.textContent = emptyMessage();
    content.append(empty);
  }
  directory.replaceChildren(content);
  restoreFocus?.focus({ preventScroll: true });
}

function emptyMessage() {
  if (!snapshot) return loading ? 'Загрузка…' : 'Данные не получены';
  if (snapshot.targets.length) return 'Ничего не найдено';
  return snapshot.warnings.length ? 'Нет доступных объектов' : 'Агентов и чатов пока нет';
}

function renderMap() {
  const nodes: SceneNode[] = [];
  let folded = 0;
  for (const group of groups) {
    if (collapsed.has(group.key)) {
      nodes.push({ id: group.key, groupKey: group.key, group: group.name, projectKey: group.targets[0].projectKey,
        title: group.name + ' · ' + group.targets.length, kind: 'group', attention: groupAttention(group) });
      folded++;
    } else {
      nodes.push(...group.targets.map(target => ({ ...target, groupKey: group.key })));
    }
  }
  element('map-count').textContent = 'На сцене: ' + nodes.length + (folded ? ' · Свёрнуто групп: ' + folded : '');
  updateViewControls();
  element('layout').hidden = !nodes.length || Boolean(mapError);
  const message = element('map-message');
  message.textContent = mapError || (nodes.length ? '' : emptyMessage());
  message.hidden = !message.textContent;
  element('labels').hidden = Boolean(mapError);
  if (!mapError) scene?.show(nodes, selectedId, layout);
}

function renderDetails() {
  const target = currentTarget();
  const outcome = selectedId ? outcomes.get(selectedId) : undefined;
  const title = element('target-title');
  const meta = element('target-meta');
  title.hidden = meta.hidden = !target;
  title.textContent = target ? titleOf(target) : '';
  meta.textContent = target ? [target.group, stateNames[target.state] ?? target.state].filter(Boolean).join(' · ') : '';
  element('target-kind').textContent = target ? targetKind(target.kind) : '';
  element('preview').textContent = target ? target.preview.trim() || 'Нет предпросмотра.' : selectionNotice || 'Выберите объект на карте или в каталоге.';
  continueButton.parentElement!.hidden = !target;
  continueButton.disabled = !target?.canContinue || loading || Boolean(loadError) || outcome?.state === 'pending';
  const status = element('send-status');
  status.dataset.state = outcome?.state ?? '';
  status.textContent = outcome?.message || (target && !target.canContinue ? 'Отправка недоступна' : '');
}

function render() {
  renderDirectory();
  renderMap();
  renderDetails();
}

function updateViewControls() {
  viewButton.hidden = Boolean(mapError) || (!walking && !groups.length);
  element('map-hint').hidden = viewButton.hidden;
}

function setWalking(active: boolean) {
  walking = active;
  scene?.setWalk(active);
  viewButton.textContent = active ? 'Вид сверху' : 'От первого лица';
  element('map-hint').textContent = active
    ? 'WASD — ходьба · тяните мышью — обзор · клик — выбор · Esc — вид сверху'
    : 'Нажмите на объект';
  updateViewControls();
}
viewButton.addEventListener('click', () => setWalking(!walking));
element('viewport').closest('section')!.addEventListener('keydown', event => {
  if (walking && event.key === 'Escape') {
    setWalking(false);
    viewButton.focus({ preventScroll: true });
  }
});

element('layout').addEventListener('change', event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || (input.value !== 'front' && input.value !== 'around')) return;
  layout = input.value;
  renderMap();
});
search.addEventListener('input', () => { selectionNotice = ''; regroup(); render(); });

async function json(url: string, options?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', ...options });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(response.ok ? 'Сервер вернул не JSON' : 'HTTP ' + response.status);
  }
  if (!response.ok) {
    throw new Error(payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string' ? payload.error : 'HTTP ' + response.status);
  }
  return payload;
}

function readSnapshot(value: unknown): Snapshot {
  if (!value || typeof value !== 'object' || !('targets' in value) || !Array.isArray(value.targets) ||
      !('warnings' in value) || !Array.isArray(value.warnings)) throw new Error('Некорректный ответ сцены');
  const warnings = value.warnings.filter((entry): entry is string => typeof entry === 'string');
  const targets: Target[] = [];
  const ids = new Set<string>();
  let skipped = 0;
  for (const row of value.targets) {
    if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id) || !['agent', 'chat'].includes(row.kind)) {
      skipped++;
      continue;
    }
    ids.add(row.id);
    const field = (name: string): string => typeof row[name] === 'string' ? row[name] : '';
    targets.push({ id: row.id, kind: row.kind, group: field('group'), groupKey: field('groupKey') || undefined,
      parentId: field('parentId') || undefined, counterpartId: field('counterpartId') || undefined,
      projectKey: field('projectKey') || undefined,
      title: field('title'), state: field('state'), preview: field('preview'), canContinue: row.canContinue === true });
  }
  if (skipped) warnings.push('Пропущено некорректных объектов: ' + skipped);
  return { targets, warnings };
}

async function refresh() {
  if (loading) return;
  loading = refreshButton.disabled = true;
  const sync = element('sync-status');
  sync.dataset.state = 'loading';
  sync.textContent = 'Обновление…';
  renderDetails();
  try {
    const next = readSnapshot(await json('/api/scene'));
    const ids = new Set(next.targets.map(target => target.id));
    if (selectedId && !ids.has(selectedId)) selectionNotice = 'Выбранного объекта больше нет в списке.';
    for (const [id, result] of outcomes) if (!ids.has(id) && result.state !== 'pending') outcomes.delete(id);
    snapshot = next;
    loadError = '';
    regroup();
    const warnings = element<HTMLDetailsElement>('warnings');
    warnings.hidden = !next.warnings.length;
    warnings.querySelector('summary')!.textContent = 'Предупреждения: ' + next.warnings.length;
    warnings.querySelector('ul')!.replaceChildren(...next.warnings.map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    element('totals').textContent = 'Объектов: ' + next.targets.length;
    sync.dataset.state = next.warnings.length ? 'partial' : 'ok';
    sync.textContent = (next.warnings.length ? 'Часть данных · ' : 'Обновлено в ') + new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    loadError = error instanceof Error ? error.message : String(error);
    sync.dataset.state = 'error';
    sync.textContent = (snapshot ? 'Показаны прежние данные: ' : 'Не удалось загрузить: ') + loadError;
  } finally {
    loading = refreshButton.disabled = false;
    render();
  }
}

continueButton.addEventListener('click', async () => {
  const target = currentTarget();
  if (!target?.canContinue || continueButton.disabled || outcomes.get(target.id)?.state === 'pending') return;
  const id = target.id;
  outcomes.set(id, { state: 'pending', message: 'Отправка…' });
  renderDetails();
  try {
    const reply = await json('/api/continue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    if (!reply || typeof reply !== 'object' || !('accepted' in reply) || reply.accepted !== true) throw new Error('Сервер не подтвердил приём');
    outcomes.set(id, { state: 'success', message: 'Команда принята' });
  } catch (error) {
    outcomes.set(id, { state: 'error', message: 'Нет подтверждения: ' + (error instanceof Error ? error.message : String(error)) });
  }
  renderDetails();
});
refreshButton.addEventListener('click', refresh);
void refresh();

const vrButton = element<HTMLButtonElement>('enter-vr');
const vrStatus = element('vr-status');
function vrMessage(message: string) {
  vrStatus.hidden = false;
  if (vrStatus.textContent !== message) vrStatus.textContent = message;
}
const chatPost = (payload: object): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
});
const chatApi: ChatApi = {
  list: () => json('/api/chats') as ReturnType<ChatApi['list']>,
  history: id => json('/api/chat/history', chatPost({ id })) as ReturnType<ChatApi['history']>,
  reply: (id, text) => json('/api/chat/reply', chatPost({ id, text })) as ReturnType<ChatApi['reply']>,
};
const controllerButton = element<HTMLButtonElement>('enter-vr-controllers');
const voiceLanguage = element<HTMLSelectElement>('voice-language');
const voicePrepare = element<HTMLButtonElement>('voice-prepare');
function language() { return voiceLanguage.value as Language | ''; }
voicePrepare.addEventListener('click', async () => {
  const selected = language();
  if (!selected) { vrMessage('Диктовка выключена'); return; }
  voicePrepare.disabled = true;
  vrMessage('Проверка микрофона и локальной модели Vosk…');
  try { await prepareVoice(selected); vrMessage('Микрофон и модель готовы · ' + selected); }
  catch (error) { vrMessage('Диктовка недоступна: ' + String(error)); }
  finally { voicePrepare.disabled = false; }
});
async function startVr(mode: 'hands' | 'controllers') {
  controllerButton.disabled = vrButton.disabled = true;
  vrMessage('Запрос VR…');
  try {
    const session = await enterVrChat(mode, chatApi, vrMessage, language() || undefined);
    session.addEventListener('end', () => { controllerButton.disabled = vrButton.disabled = false; }, { once: true });
  } catch (error) {
    vrMessage((mode === 'hands' ? 'Не удалось открыть VR с руками: ' : 'Не удалось открыть VR с контроллерами: ') + String(error));
    controllerButton.disabled = vrButton.disabled = false;
  }
}
vrButton.addEventListener('click', () => void startVr('hands'));
controllerButton.addEventListener('click', () => void startVr('controllers'));
