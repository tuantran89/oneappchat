/**
 * @jest-environment jsdom
 */
import {
  RECIPE_BADGE_TARGETS,
  SERVICE_CATALOG,
  detectBadgeCount,
  detectCustomBadge,
  detectDiscordBadge,
  detectGmailBadge,
  detectGoogleCalendarBadge,
  detectGoogleDriveBadge,
  detectGoogleMeetBadge,
  detectInstagramBadge,
  detectMessengerBadge,
  detectOnedriveBadge,
  detectOutlookBadge,
  detectSlackBadge,
  detectTeamsBadge,
  detectTelegramBadge,
  detectWhatsappBadge,
  detectZaloBadge,
  detectZaloOaBadge,
  parsePositiveInt,
  parseTitleBadgeCount,
} from '../index';

describe('@onechat/shared badge detectors', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.title = '';
  });

  describe('RECIPE_BADGE_TARGETS metadata', () => {
    it('defines container, badge, and attribute selectors for all 16 recipes', () => {
      expect(SERVICE_CATALOG).toHaveLength(16);
      for (const recipe of SERVICE_CATALOG) {
        const target = RECIPE_BADGE_TARGETS[recipe.id];
        expect(target).toBeDefined();
        expect(target.containerSelectors.length).toBeGreaterThan(0);
        expect(target.badgeSelectors.length).toBeGreaterThan(0);
        expect(target.attributes).toEqual(
          expect.arrayContaining([
            'class',
            'aria-label',
            'data-testid',
            'data-tid',
            'data-icon',
            'data-id',
            'data-qa',
            'data-inp',
            'data-onechat-unread',
          ]),
        );
      }
    });
  });

  describe('parsePositiveInt and parseTitleBadgeCount', () => {
    it('extracts positive integers, clamps to 9999, and rejects invalid inputs', () => {
      expect(parsePositiveInt('7')).toBe(7);
      expect(parsePositiveInt('99+')).toBe(99);
      expect(parsePositiveInt('14 unread messages')).toBe(14);
      expect(parsePositiveInt('50000')).toBe(9999);
      expect(parsePositiveInt('0')).toBe(0);
      expect(parsePositiveInt('none')).toBe(0);
      expect(parsePositiveInt('')).toBe(0);
      expect(parsePositiveInt(null)).toBe(0);
      expect(parsePositiveInt(undefined)).toBe(0);
    });

    it('parses title badge counts from parentheses and brackets with clamping', () => {
      expect(parseTitleBadgeCount('(4) Zalo')).toBe(4);
      expect(parseTitleBadgeCount('[12] Messenger')).toBe(12);
      expect(parseTitleBadgeCount('(99+) Telegram')).toBe(99);
      expect(parseTitleBadgeCount('(123456) Teams')).toBe(9999);
      expect(parseTitleBadgeCount('• ( 6 ) Discord')).toBe(6);
      expect(parseTitleBadgeCount('Slack - general')).toBe(0);
      expect(parseTitleBadgeCount('')).toBe(0);
      expect(parseTitleBadgeCount(null)).toBe(0);
      expect(parseTitleBadgeCount(undefined)).toBe(0);
    });
  });

  describe('all 16 recipe detectors', () => {
    it('detects Zalo direct, muted, and title counts', () => {
      document.body.innerHTML = `
        <div class="conv-unread">3</div>
        <div data-id="unread-2" aria-label="2 unread"></div>
        <div class="conv-unread muted">4</div>
        <div data-id="unread-muted" class="muted"></div>
      `;
      expect(detectZaloBadge(document, '(2) Zalo')).toEqual({ direct: 5, indirect: 5 });
      expect(detectZaloBadge(document, '(12) Zalo')).toEqual({ direct: 12, indirect: 5 });
    });

    it('detects Telegram Web A/K direct and muted unread badges', () => {
      document.body.innerHTML = `
        <span class="Badge unread">4</span>
        <span class="dialog-subtitle-badge-unread">1</span>
        <span class="Badge unread muted">6</span>
        <span class="dialog-subtitle-badge-unread is-muted"></span>
      `;
      expect(detectTelegramBadge(document, 'Telegram')).toEqual({ direct: 5, indirect: 7 });
      expect(detectTelegramBadge(document, '(9) Telegram')).toEqual({ direct: 9, indirect: 7 });
    });

    it('detects Messenger numeric and dot badges', () => {
      document.body.innerHTML = `
        <div data-testid="mwthreadlist-unread"></div>
        <span aria-label="3 unread messages"></span>
        <span aria-label="unread chat"></span>
      `;
      expect(detectMessengerBadge(document, 'Messenger')).toEqual({ direct: 5, indirect: 0 });
      expect(detectMessengerBadge(document, '(9) Messenger')).toEqual({ direct: 9, indirect: 0 });
    });

    it('detects WhatsApp direct vs muted chat badges', () => {
      document.body.innerHTML = `
        <div role="listitem">
          <span data-testid="icon-unread-count">2</span>
        </div>
        <div role="listitem">
          <span data-testid="muted"></span>
          <span data-testid="icon-unread-count">5</span>
        </div>
        <div data-testid="cell-frame-container">
          <span data-icon="muted"></span>
          <span aria-label="unread message"></span>
        </div>
      `;
      expect(detectWhatsappBadge(document, '(1) WhatsApp')).toEqual({ direct: 2, indirect: 6 });
      expect(detectWhatsappBadge(document, '(7) WhatsApp')).toEqual({ direct: 7, indirect: 6 });
    });

    it('detects Discord direct mentions, unread channels, and title dot', () => {
      document.body.innerHTML = `
        <div class="numberBadge_1">3</div>
        <div class="modeUnread_1"></div>
        <div class="unreadImportant_1"></div>
      `;
      expect(detectDiscordBadge(document, '• Discord')).toEqual({ direct: 3, indirect: 2 });

      document.body.innerHTML = '';
      expect(detectDiscordBadge(document, '● #general | Discord')).toEqual({
        direct: 0,
        indirect: 1,
      });
    });

    it('detects Slack mentions, unread channels, and title markers', () => {
      document.body.innerHTML = `
        <span class="p-channel_sidebar__badge">2</span>
        <span data-qa="channel_sidebar_badge">1</span>
        <div class="p-channel_sidebar__channel--unread"></div>
        <div data-qa="channel_sidebar_name_unread"></div>
      `;
      expect(detectSlackBadge(document, '* Workspace - Slack')).toEqual({
        direct: 3,
        indirect: 2,
      });

      document.body.innerHTML = '';
      expect(detectSlackBadge(document, '! Slack')).toEqual({ direct: 0, indirect: 1 });
    });

    it('detects Microsoft Teams app-bar badges and unread chat list items', () => {
      document.body.innerHTML = `
        <span data-tid="app-bar-badge">4</span>
        <div data-tid="chat-list-item-1" aria-label="Alice unread message"></div>
      `;
      expect(detectTeamsBadge(document, '(2) Microsoft Teams')).toEqual({
        direct: 4,
        indirect: 0,
      });

      document.body.innerHTML = `
        <div data-tid="chat-list-item-1" aria-label="Alice unread message"></div>
        <div data-inp="unread-chat-2"></div>
      `;
      expect(detectTeamsBadge(document, 'Microsoft Teams')).toEqual({
        direct: 0,
        indirect: 2,
      });

      expect(detectTeamsBadge(document, '(8) Microsoft Teams')).toEqual({
        direct: 8,
        indirect: 2,
      });
    });

    it('detects Instagram Direct unread counts from DOM and title', () => {
      document.body.innerHTML = `
        <a href="/direct/inbox/"><span aria-label="4 unread messages"></span></a>
      `;
      expect(detectInstagramBadge(document, 'Instagram')).toEqual({ direct: 4, indirect: 0 });
      expect(detectInstagramBadge(document, '(7) Instagram')).toEqual({ direct: 7, indirect: 0 });
    });

    it('detects Zalo OA unread counts using Zalo badge selectors', () => {
      document.body.innerHTML = `<div class="conv-unread">6</div>`;
      expect(detectZaloOaBadge(document, 'Zalo OA')).toEqual({ direct: 6, indirect: 0 });
    });

    it('detects Gmail inbox unread counts from Inbox title, .bsU, and aria-label', () => {
      expect(detectGmailBadge(document, 'Inbox (3) - user@gmail.com - Gmail')).toEqual({
        direct: 3,
        indirect: 0,
      });

      document.body.innerHTML = `<div class="bsU">11</div>`;
      expect(detectGmailBadge(document, 'Gmail')).toEqual({ direct: 11, indirect: 0 });

      document.body.innerHTML = `<span aria-label="5 unread"></span>`;
      expect(detectGmailBadge(document, 'Gmail')).toEqual({ direct: 5, indirect: 0 });
    });

    it('detects Outlook unread counts from DOM and title', () => {
      document.body.innerHTML = `<span class="unreadCount">8</span>`;
      expect(detectOutlookBadge(document, 'Outlook')).toEqual({ direct: 8, indirect: 0 });
      expect(detectOutlookBadge(document, '(12) Mail - Outlook')).toEqual({
        direct: 12,
        indirect: 0,
      });
    });

    it('detects Google Calendar, Meet, Drive, and OneDrive badges defensively', () => {
      document.body.innerHTML = `<span data-onechat-unread="2"></span>`;
      expect(detectGoogleCalendarBadge(document, 'Google Calendar')).toEqual({
        direct: 2,
        indirect: 0,
      });

      document.body.innerHTML = `<span aria-label="3 waiting to join"></span>`;
      expect(detectGoogleMeetBadge(document, 'Meet')).toEqual({ direct: 3, indirect: 0 });

      document.body.innerHTML = `<span data-testid="unread-count">4</span>`;
      expect(detectGoogleDriveBadge(document, 'My Drive - Google Drive')).toEqual({
        direct: 4,
        indirect: 0,
      });

      document.body.innerHTML = `<span class="unread-badge">5</span>`;
      expect(detectOnedriveBadge(document, '(1) OneDrive')).toEqual({ direct: 5, indirect: 0 });
    });

    it('detects Custom web app badges via data-onechat-unread and title markers', () => {
      document.body.innerHTML = `
        <span data-onechat-unread="5"></span>
        <span data-onechat-unread="2"></span>
      `;
      expect(detectCustomBadge(document, '• Internal Portal')).toEqual({
        direct: 7,
        indirect: 1,
      });
      expect(detectCustomBadge(document, '(15) Internal Portal')).toEqual({
        direct: 15,
        indirect: 0,
      });
    });
  });

  describe('detectBadgeCount dispatcher and error isolation', () => {
    it('dispatches all 16 recipes and falls back to custom for unknown ids', () => {
      document.title = '(5) Chat';
      expect(detectBadgeCount('zalo', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('telegram', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('messenger', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('whatsapp', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('instagram', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('zalo-oa', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('gmail', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('outlook', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('google-calendar', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('google-meet', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('google-drive', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('onedrive', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('discord', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('slack', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('teams', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('custom', document)).toEqual({ direct: 5, indirect: 0 });
      expect(detectBadgeCount('unknown-recipe', document)).toEqual({ direct: 5, indirect: 0 });
    });

    it('isolates exceptions from malformed or detached DOM documents', () => {
      const throwingDoc = {
        get title(): string {
          throw new Error('Detached document');
        },
        querySelectorAll: () => {
          throw new Error('DOM error');
        },
      } as unknown as Document;

      expect(detectBadgeCount('teams', throwingDoc)).toEqual({ direct: 0, indirect: 0 });
      expect(detectBadgeCount('zalo', throwingDoc, '(3) Safe')).toEqual({
        direct: 3,
        indirect: 0,
      });
      expect(detectBadgeCount('custom', null as unknown as Document, '(2) NullDoc')).toEqual({
        direct: 2,
        indirect: 0,
      });
    });
  });
});
