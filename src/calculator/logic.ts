export const PASSCODE = '190311';
const MAX_LENGTH = 14;
const ERROR = 'Error';
type Operator = '+' | '-' | '*' | '/';
const SYMBOLS: Record<Operator, string> = { '*': '×', '/': '÷', '-': '−', '+': '+' };

const isOperator = (key: string): key is Operator => key in SYMBOLS;

function compute(a: number, b: number, operator: Operator) {
  switch (operator) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    default: return a / b;
  }
}

/** A number as text that fits the display, without rounding noise such as 0.30000000000000004. */
export function formatNumber(value: number) {
  if (!Number.isFinite(value)) return ERROR;
  const text = String(Number(value.toPrecision(12)));
  return text.length <= MAX_LENGTH + 1 ? text : value.toExponential(7).replace(/\.?0+e/, 'e').replace('e+', 'e');
}

/** The calculator itself, without any page elements. */
export class Calculator {
  history: string;
  display: string;
  _typedDigits: string;
  _startNew: boolean;
  _operator: Operator | null;
  _previous: number;

  constructor() {
    this.clear();
  }

  clear() {
    this.display = '0';
    this.history = '';
    this._previous = 0;
    this._operator = null;
    this._startNew = false;
    this._typedDigits = '';
  }

  get _value() {
    return parseFloat(this.display) || 0;
  }

  /**
   * Handles a key: a digit, '.', an operator, '=', '%', 'AC', 'BACK' or 'SIGN'.
   * @returns {boolean} true when the passcode was just entered
   */
  press(key: string) {
    if (this.display === ERROR && !/^[0-9.]$/.test(key)) {
      this.clear();
      return false;
    }
    if (/^[0-9]$/.test(key)) this._digit(key);
    else if (key === '.') this._point();
    else if (key === 'AC') this.clear();
    else if (key === 'BACK') this._backspace();
    else if (key === 'SIGN') this._negate();
    else if (key === '%') this.display = formatNumber(this._value / 100);
    else if (isOperator(key)) this._chooseOperator(key);
    else if (key === '=') return this._equals();
    return false;
  }

  _digit(digit: string) {
    this._typedDigits = (this._typedDigits + digit).slice(-12);
    if (this.display === '0' || this._startNew) {
      this.display = digit;
      this._startNew = false;
    } else if (this.display.length < MAX_LENGTH) {
      this.display += digit;
    }
  }

  _point() {
    if (this._startNew) {
      this.display = '0.';
      this._startNew = false;
    } else if (!this.display.includes('.')) {
      this.display += '.';
    }
  }

  _backspace() {
    this._typedDigits = this._typedDigits.slice(0, -1);
    if (this._startNew) return;
    const shorter = this.display.slice(0, -1);
    this.display = shorter === '' || shorter === '-' ? '0' : shorter;
  }

  _negate() {
    if (this.display === '0') return;
    this.display = this.display.startsWith('-') ? this.display.slice(1) : `-${this.display}`;
  }

  _chooseOperator(operator: Operator) {
    if (this._operator && !this._startNew) {
      this.display = formatNumber(compute(this._previous, this._value, this._operator));
      if (this.display === ERROR) {
        this._fail();
        return;
      }
    }
    this._previous = this._value;
    this._operator = operator;
    this._startNew = true;
    this.history = `${formatNumber(this._previous)} ${SYMBOLS[operator]}`;
  }

  _equals() {
    if (this._typedDigits.endsWith(PASSCODE)) {
      this.clear();
      return true;
    }
    if (!this._operator) return false;
    const value = this._value;
    this.history = `${formatNumber(this._previous)} ${SYMBOLS[this._operator]} ${formatNumber(value)} =`;
    this.display = formatNumber(compute(this._previous, value, this._operator));
    this._previous = 0;
    this._operator = null;
    this._startNew = true;
    return false;
  }

  _fail() {
    this._previous = 0;
    this._operator = null;
    this._startNew = true;
  }
}
