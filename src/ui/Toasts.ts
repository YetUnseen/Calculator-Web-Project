import { Live } from './dom';

/** A short message that goes away by itself. */
class Toast {
  _timer: number;
  live: Live;

  constructor(id: string) {
    this.live = new Live(id);
    this._timer = 0;
  }

  show(text: string, seconds: number) {
    this.live.text(text);
    this.live.show(true);
    clearTimeout(this._timer);
    this._timer = window.setTimeout(() => this.live.show(false), seconds * 1000);
  }

  hide() {
    clearTimeout(this._timer);
    this.live.show(false);
  }
}

/** The messages at the top of the screen: one line for news and one for money. */
export class Toasts {
  _money: Toast;
  _news: Toast;

  constructor() {
    this._news = new Toast('hud-toast');
    this._money = new Toast('hud-bonus-pill');
  }

  message(text: string, seconds = 1.4) {
    this._news.show(text, seconds);
  }

  bonus(text: string) {
    this._money.live.toggle('fine', false);
    this._money.show(text, 1.8);
  }

  fine(text: string) {
    this._money.live.toggle('fine', true);
    this._money.show(text, 2.8);
  }

  clear() {
    this._news.hide();
    this._money.hide();
  }
}
