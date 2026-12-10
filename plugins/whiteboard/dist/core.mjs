import { createRequire } from 'module'; const require = createRequire(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/ws/lib/constants.js
var require_constants = __commonJS({
  "node_modules/ws/lib/constants.js"(exports, module) {
    "use strict";
    var BINARY_TYPES = ["nodebuffer", "arraybuffer", "fragments"];
    var hasBlob = typeof Blob !== "undefined";
    if (hasBlob) BINARY_TYPES.push("blob");
    module.exports = {
      BINARY_TYPES,
      CLOSE_TIMEOUT: 3e4,
      EMPTY_BUFFER: Buffer.alloc(0),
      GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      hasBlob,
      kForOnEventAttribute: /* @__PURE__ */ Symbol("kIsForOnEventAttribute"),
      kListener: /* @__PURE__ */ Symbol("kListener"),
      kStatusCode: /* @__PURE__ */ Symbol("status-code"),
      kWebSocket: /* @__PURE__ */ Symbol("websocket"),
      NOOP: () => {
      }
    };
  }
});

// node_modules/ws/lib/buffer-util.js
var require_buffer_util = __commonJS({
  "node_modules/ws/lib/buffer-util.js"(exports, module) {
    "use strict";
    var { websocketMask, websocketUnmask } = __require("http");
    var {
      types: { isAnyArrayBuffer }
    } = __require("util");
    var { EMPTY_BUFFER } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    function concat(list, totalLength) {
      if (list.length === 0) return EMPTY_BUFFER;
      if (list.length === 1) return list[0];
      const target = Buffer.allocUnsafe(totalLength);
      let offset = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = list[i];
        target.set(buf, offset);
        offset += buf.length;
      }
      if (offset < totalLength) {
        return new FastBuffer(target.buffer, target.byteOffset, offset);
      }
      return target;
    }
    function _mask(source, mask, output, offset, length) {
      for (let i = 0; i < length; i++) {
        output[offset + i] = source[i] ^ mask[i & 3];
      }
    }
    function _unmask(buffer, mask) {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] ^= mask[i & 3];
      }
    }
    function toArrayBuffer(buf) {
      if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
      }
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
    }
    function toBuffer(data) {
      toBuffer.readOnly = true;
      if (Buffer.isBuffer(data)) return data;
      let buf;
      if (isAnyArrayBuffer(data)) {
        buf = new FastBuffer(data);
      } else if (ArrayBuffer.isView(data)) {
        buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
      } else {
        buf = Buffer.from(data);
        toBuffer.readOnly = false;
      }
      return buf;
    }
    module.exports = {
      concat,
      mask: _mask,
      toArrayBuffer,
      toBuffer,
      unmask: _unmask
    };
    if (websocketMask) {
      module.exports.mask = function(source, mask, output, offset, length) {
        if (length < 24) _mask(source, mask, output, offset, length);
        else websocketMask(source, mask, output, offset, length);
      };
      module.exports.unmask = function(buffer, mask) {
        if (buffer.length < 24) _unmask(buffer, mask);
        else websocketUnmask(buffer, mask);
      };
    } else if (!process.env.WS_NO_BUFFER_UTIL) {
      try {
        const bufferUtil = __require("bufferutil");
        module.exports.mask = function(source, mask, output, offset, length) {
          if (length < 48) _mask(source, mask, output, offset, length);
          else bufferUtil.mask(source, mask, output, offset, length);
        };
        module.exports.unmask = function(buffer, mask) {
          if (buffer.length < 32) _unmask(buffer, mask);
          else bufferUtil.unmask(buffer, mask);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/limiter.js
var require_limiter = __commonJS({
  "node_modules/ws/lib/limiter.js"(exports, module) {
    "use strict";
    var kDone = /* @__PURE__ */ Symbol("kDone");
    var kRun = /* @__PURE__ */ Symbol("kRun");
    var Limiter = class {
      /**
       * Creates a new `Limiter`.
       *
       * @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
       *     to run concurrently
       */
      constructor(concurrency) {
        this[kDone] = () => {
          this.pending--;
          this[kRun]();
        };
        this.concurrency = concurrency || Infinity;
        this.jobs = [];
        this.pending = 0;
      }
      /**
       * Adds a job to the queue.
       *
       * @param {Function} job The job to run
       * @public
       */
      add(job) {
        this.jobs.push(job);
        this[kRun]();
      }
      /**
       * Removes a job from the queue and runs it if possible.
       *
       * @private
       */
      [kRun]() {
        if (this.pending === this.concurrency) return;
        if (this.jobs.length) {
          const job = this.jobs.shift();
          this.pending++;
          job(this[kDone]);
        }
      }
    };
    module.exports = Limiter;
  }
});

// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = __commonJS({
  "node_modules/ws/lib/permessage-deflate.js"(exports, module) {
    "use strict";
    var zlib = __require("zlib");
    var bufferUtil = require_buffer_util();
    var Limiter = require_limiter();
    var { kStatusCode } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    var TRAILER = Buffer.from([0, 0, 255, 255]);
    var kPerMessageDeflate = /* @__PURE__ */ Symbol("permessage-deflate");
    var kTotalLength = /* @__PURE__ */ Symbol("total-length");
    var kCallback = /* @__PURE__ */ Symbol("callback");
    var kBuffers = /* @__PURE__ */ Symbol("buffers");
    var kError = /* @__PURE__ */ Symbol("error");
    var windowBitsRegex = /^(?:[89]|1[0-5])$/;
    var zlibLimiter;
    var PerMessageDeflate2 = class {
      /**
       * Creates a PerMessageDeflate instance.
       *
       * @param {Object} [options] Configuration options
       * @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
       *     for, or request, a custom client window size
       * @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
       *     acknowledge disabling of client context takeover
       * @param {Number} [options.concurrencyLimit=10] The number of concurrent
       *     calls to zlib
       * @param {Boolean} [options.isServer=false] Create the instance in either
       *     server or client mode
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
       *     use of a custom server window size
       * @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
       *     disabling of server context takeover
       * @param {Number} [options.threshold=1024] Size (in bytes) below which
       *     messages should not be compressed if context takeover is disabled
       * @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
       *     deflate
       * @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
       *     inflate
       */
      constructor(options) {
        this._options = options || {};
        this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
        this._maxPayload = this._options.maxPayload | 0;
        this._isServer = !!this._options.isServer;
        this._deflate = null;
        this._inflate = null;
        this.params = null;
        if (!zlibLimiter) {
          const concurrency = this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10;
          zlibLimiter = new Limiter(concurrency);
        }
      }
      /**
       * @type {String}
       */
      static get extensionName() {
        return "permessage-deflate";
      }
      /**
       * Create an extension negotiation offer.
       *
       * @return {Object} Extension parameters
       * @public
       */
      offer() {
        const params = {};
        if (this._options.serverNoContextTakeover) {
          params.server_no_context_takeover = true;
        }
        if (this._options.clientNoContextTakeover) {
          params.client_no_context_takeover = true;
        }
        if (this._options.serverMaxWindowBits) {
          params.server_max_window_bits = this._options.serverMaxWindowBits;
        }
        if (this._options.clientMaxWindowBits) {
          params.client_max_window_bits = this._options.clientMaxWindowBits;
        } else if (this._options.clientMaxWindowBits == null) {
          params.client_max_window_bits = true;
        }
        return params;
      }
      /**
       * Accept an extension negotiation offer/response.
       *
       * @param {Array} configurations The extension negotiation offers/response
       * @return {Object} Accepted configuration
       * @public
       */
      accept(configurations) {
        configurations = this.normalizeParams(configurations);
        this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
        return this.params;
      }
      /**
       * Releases all resources used by the extension.
       *
       * @public
       */
      cleanup() {
        if (this._inflate) {
          this._inflate.close();
          this._inflate = null;
        }
        if (this._deflate) {
          const callback = this._deflate[kCallback];
          this._deflate.close();
          this._deflate = null;
          if (callback) {
            callback(
              new Error(
                "The deflate stream was closed while data was being processed"
              )
            );
          }
        }
      }
      /**
       *  Accept an extension negotiation offer.
       *
       * @param {Array} offers The extension negotiation offers
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsServer(offers) {
        const opts = this._options;
        const accepted = offers.find((params) => {
          if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) {
            return false;
          }
          return true;
        });
        if (!accepted) {
          throw new Error("None of the extension offers can be accepted");
        }
        if (opts.serverNoContextTakeover) {
          accepted.server_no_context_takeover = true;
        }
        if (opts.clientNoContextTakeover) {
          accepted.client_no_context_takeover = true;
        }
        if (typeof opts.serverMaxWindowBits === "number") {
          accepted.server_max_window_bits = opts.serverMaxWindowBits;
        }
        if (typeof opts.clientMaxWindowBits === "number") {
          accepted.client_max_window_bits = opts.clientMaxWindowBits;
        } else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) {
          delete accepted.client_max_window_bits;
        }
        return accepted;
      }
      /**
       * Accept the extension negotiation response.
       *
       * @param {Array} response The extension negotiation response
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsClient(response) {
        const params = response[0];
        if (this._options.clientNoContextTakeover === false && params.client_no_context_takeover) {
          throw new Error('Unexpected parameter "client_no_context_takeover"');
        }
        if (!params.client_max_window_bits) {
          if (typeof this._options.clientMaxWindowBits === "number") {
            params.client_max_window_bits = this._options.clientMaxWindowBits;
          }
        } else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) {
          throw new Error(
            'Unexpected or invalid parameter "client_max_window_bits"'
          );
        }
        return params;
      }
      /**
       * Normalize parameters.
       *
       * @param {Array} configurations The extension negotiation offers/response
       * @return {Array} The offers/response with normalized parameters
       * @private
       */
      normalizeParams(configurations) {
        configurations.forEach((params) => {
          Object.keys(params).forEach((key) => {
            let value = params[key];
            if (value.length > 1) {
              throw new Error(`Parameter "${key}" must have only a single value`);
            }
            value = value[0];
            if (key === "client_max_window_bits") {
              if (value !== true) {
                if (!windowBitsRegex.test(value)) {
                  throw new TypeError(
                    `Invalid value for parameter "${key}": ${value}`
                  );
                }
                value = +value;
              } else if (!this._isServer) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else if (key === "server_max_window_bits") {
              if (!windowBitsRegex.test(value)) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
              value = +value;
            } else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
              if (value !== true) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else {
              throw new Error(`Unknown parameter "${key}"`);
            }
            params[key] = value;
          });
        });
        return configurations;
      }
      /**
       * Decompress data. Concurrency limited.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      decompress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._decompress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Compress data. Concurrency limited.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      compress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._compress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Decompress data.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _decompress(data, fin, callback) {
        const endpoint = this._isServer ? "client" : "server";
        if (!this._inflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._inflate = zlib.createInflateRaw({
            ...this._options.zlibInflateOptions,
            windowBits
          });
          this._inflate[kPerMessageDeflate] = this;
          this._inflate[kTotalLength] = 0;
          this._inflate[kBuffers] = [];
          this._inflate.on("error", inflateOnError);
          this._inflate.on("data", inflateOnData);
        }
        this._inflate[kCallback] = callback;
        this._inflate.write(data);
        if (fin) this._inflate.write(TRAILER);
        this._inflate.flush(() => {
          const err = this._inflate[kError];
          if (err) {
            this._inflate.close();
            this._inflate = null;
            callback(err);
            return;
          }
          const data2 = bufferUtil.concat(
            this._inflate[kBuffers],
            this._inflate[kTotalLength]
          );
          if (this._inflate._readableState.endEmitted) {
            this._inflate.close();
            this._inflate = null;
          } else {
            this._inflate[kTotalLength] = 0;
            this._inflate[kBuffers] = [];
            if (fin && this.params[`${endpoint}_no_context_takeover`]) {
              this._inflate.reset();
            }
          }
          callback(null, data2);
        });
      }
      /**
       * Compress data.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _compress(data, fin, callback) {
        const endpoint = this._isServer ? "server" : "client";
        if (!this._deflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._deflate = zlib.createDeflateRaw({
            ...this._options.zlibDeflateOptions,
            windowBits
          });
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          this._deflate.on("data", deflateOnData);
        }
        this._deflate[kCallback] = callback;
        this._deflate.write(data);
        this._deflate.flush(zlib.Z_SYNC_FLUSH, () => {
          if (!this._deflate) {
            return;
          }
          let data2 = bufferUtil.concat(
            this._deflate[kBuffers],
            this._deflate[kTotalLength]
          );
          if (fin) {
            data2 = new FastBuffer(data2.buffer, data2.byteOffset, data2.length - 4);
          }
          this._deflate[kCallback] = null;
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          if (fin && this.params[`${endpoint}_no_context_takeover`]) {
            this._deflate.reset();
          }
          callback(null, data2);
        });
      }
    };
    module.exports = PerMessageDeflate2;
    function deflateOnData(chunk) {
      this[kBuffers].push(chunk);
      this[kTotalLength] += chunk.length;
    }
    function inflateOnData(chunk) {
      this[kTotalLength] += chunk.length;
      if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
        this[kBuffers].push(chunk);
        return;
      }
      this[kError] = new RangeError("Max payload size exceeded");
      this[kError].code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
      this[kError][kStatusCode] = 1009;
      this.removeListener("data", inflateOnData);
      this.reset();
    }
    function inflateOnError(err) {
      this[kPerMessageDeflate]._inflate = null;
      if (this[kError]) {
        this[kCallback](this[kError]);
        return;
      }
      err[kStatusCode] = 1007;
      this[kCallback](err);
    }
  }
});

// node_modules/ws/lib/validation.js
var require_validation = __commonJS({
  "node_modules/ws/lib/validation.js"(exports, module) {
    "use strict";
    var { isUtf8 } = __require("buffer");
    var { hasBlob } = require_constants();
    var tokenChars = [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 0 - 15
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 16 - 31
      0,
      1,
      0,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      // 32 - 47
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      // 48 - 63
      0,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 64 - 79
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      // 80 - 95
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 96 - 111
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0
      // 112 - 127
    ];
    function isValidStatusCode(code) {
      return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
    }
    function _isValidUTF8(buf) {
      const len = buf.length;
      let i = 0;
      while (i < len) {
        if ((buf[i] & 128) === 0) {
          i++;
        } else if ((buf[i] & 224) === 192) {
          if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) {
            return false;
          }
          i += 2;
        } else if ((buf[i] & 240) === 224) {
          if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || // Overlong
          buf[i] === 237 && (buf[i + 1] & 224) === 160) {
            return false;
          }
          i += 3;
        } else if ((buf[i] & 248) === 240) {
          if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || // Overlong
          buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) {
            return false;
          }
          i += 4;
        } else {
          return false;
        }
      }
      return true;
    }
    function isBlob(value) {
      return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
    }
    module.exports = {
      isBlob,
      isValidStatusCode,
      isValidUTF8: _isValidUTF8,
      tokenChars
    };
    if (isUtf8) {
      module.exports.isValidUTF8 = function(buf) {
        return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
      };
    } else if (!process.env.WS_NO_UTF_8_VALIDATE) {
      try {
        const isValidUTF8 = __require("utf-8-validate");
        module.exports.isValidUTF8 = function(buf) {
          return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/receiver.js
var require_receiver = __commonJS({
  "node_modules/ws/lib/receiver.js"(exports, module) {
    "use strict";
    var { Writable } = __require("stream");
    var PerMessageDeflate2 = require_permessage_deflate();
    var {
      BINARY_TYPES,
      EMPTY_BUFFER,
      kStatusCode,
      kWebSocket
    } = require_constants();
    var { concat, toArrayBuffer, unmask } = require_buffer_util();
    var { isValidStatusCode, isValidUTF8 } = require_validation();
    var FastBuffer = Buffer[Symbol.species];
    var GET_INFO = 0;
    var GET_PAYLOAD_LENGTH_16 = 1;
    var GET_PAYLOAD_LENGTH_64 = 2;
    var GET_MASK = 3;
    var GET_DATA = 4;
    var INFLATING = 5;
    var DEFER_EVENT = 6;
    var Receiver2 = class extends Writable {
      /**
       * Creates a Receiver instance.
       *
       * @param {Object} [options] Options object
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {String} [options.binaryType=nodebuffer] The type for binary data
       * @param {Object} [options.extensions] An object containing the negotiated
       *     extensions
       * @param {Boolean} [options.isServer=false] Specifies whether to operate in
       *     client or server mode
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       */
      constructor(options = {}) {
        super();
        this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
        this._binaryType = options.binaryType || BINARY_TYPES[0];
        this._extensions = options.extensions || {};
        this._isServer = !!options.isServer;
        this._maxBufferedChunks = options.maxBufferedChunks | 0;
        this._maxFragments = options.maxFragments | 0;
        this._maxPayload = options.maxPayload | 0;
        this._skipUTF8Validation = !!options.skipUTF8Validation;
        this[kWebSocket] = void 0;
        this._bufferedBytes = 0;
        this._buffers = [];
        this._compressed = false;
        this._payloadLength = 0;
        this._mask = void 0;
        this._fragmented = 0;
        this._masked = false;
        this._fin = false;
        this._opcode = 0;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._numFragments = 0;
        this._fragments = [];
        this._errored = false;
        this._loop = false;
        this._state = GET_INFO;
      }
      /**
       * Implements `Writable.prototype._write()`.
       *
       * @param {Buffer} chunk The chunk of data to write
       * @param {String} encoding The character encoding of `chunk`
       * @param {Function} cb Callback
       * @private
       */
      _write(chunk, encoding, cb) {
        if (this._opcode === 8 && this._state == GET_INFO) return cb();
        if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
          cb(
            this.createError(
              RangeError,
              "Too many buffered chunks",
              false,
              1008,
              "WS_ERR_TOO_MANY_BUFFERED_PARTS"
            )
          );
          return;
        }
        this._bufferedBytes += chunk.length;
        this._buffers.push(chunk);
        this.startLoop(cb);
      }
      /**
       * Consumes `n` bytes from the buffered data.
       *
       * @param {Number} n The number of bytes to consume
       * @return {Buffer} The consumed bytes
       * @private
       */
      consume(n) {
        this._bufferedBytes -= n;
        if (n === this._buffers[0].length) return this._buffers.shift();
        if (n < this._buffers[0].length) {
          const buf = this._buffers[0];
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + n,
            buf.length - n
          );
          return new FastBuffer(buf.buffer, buf.byteOffset, n);
        }
        const dst = Buffer.allocUnsafe(n);
        do {
          const buf = this._buffers[0];
          const offset = dst.length - n;
          if (n >= buf.length) {
            dst.set(this._buffers.shift(), offset);
          } else {
            dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
            this._buffers[0] = new FastBuffer(
              buf.buffer,
              buf.byteOffset + n,
              buf.length - n
            );
          }
          n -= buf.length;
        } while (n > 0);
        return dst;
      }
      /**
       * Starts the parsing loop.
       *
       * @param {Function} cb Callback
       * @private
       */
      startLoop(cb) {
        this._loop = true;
        do {
          switch (this._state) {
            case GET_INFO:
              this.getInfo(cb);
              break;
            case GET_PAYLOAD_LENGTH_16:
              this.getPayloadLength16(cb);
              break;
            case GET_PAYLOAD_LENGTH_64:
              this.getPayloadLength64(cb);
              break;
            case GET_MASK:
              this.getMask();
              break;
            case GET_DATA:
              this.getData(cb);
              break;
            case INFLATING:
            case DEFER_EVENT:
              this._loop = false;
              return;
          }
        } while (this._loop);
        if (!this._errored) cb();
      }
      /**
       * Reads the first two bytes of a frame.
       *
       * @param {Function} cb Callback
       * @private
       */
      getInfo(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        let buf = this._buffers[0];
        if (buf.length > 2) {
          this._bufferedBytes -= 2;
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + 2,
            buf.length - 2
          );
        } else {
          buf = this.consume(2);
        }
        if ((buf[0] & 48) !== 0) {
          const error = this.createError(
            RangeError,
            "RSV2 and RSV3 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_2_3"
          );
          cb(error);
          return;
        }
        const compressed = (buf[0] & 64) === 64;
        if (compressed && !this._extensions[PerMessageDeflate2.extensionName]) {
          const error = this.createError(
            RangeError,
            "RSV1 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_1"
          );
          cb(error);
          return;
        }
        this._fin = (buf[0] & 128) === 128;
        this._opcode = buf[0] & 15;
        this._payloadLength = buf[1] & 127;
        if (this._opcode === 0) {
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (!this._fragmented) {
            const error = this.createError(
              RangeError,
              "invalid opcode 0",
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._opcode = this._fragmented;
        } else if (this._opcode === 1 || this._opcode === 2) {
          if (this._fragmented) {
            const error = this.createError(
              RangeError,
              `invalid opcode ${this._opcode}`,
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._compressed = compressed;
        } else if (this._opcode > 7 && this._opcode < 11) {
          if (!this._fin) {
            const error = this.createError(
              RangeError,
              "FIN must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_FIN"
            );
            cb(error);
            return;
          }
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
            const error = this.createError(
              RangeError,
              `invalid payload length ${this._payloadLength}`,
              true,
              1002,
              "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"
            );
            cb(error);
            return;
          }
        } else {
          const error = this.createError(
            RangeError,
            `invalid opcode ${this._opcode}`,
            true,
            1002,
            "WS_ERR_INVALID_OPCODE"
          );
          cb(error);
          return;
        }
        if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
        this._masked = (buf[1] & 128) === 128;
        if (this._isServer) {
          if (!this._masked) {
            const error = this.createError(
              RangeError,
              "MASK must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_MASK"
            );
            cb(error);
            return;
          }
        } else if (this._masked) {
          const error = this.createError(
            RangeError,
            "MASK must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_MASK"
          );
          cb(error);
          return;
        }
        if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
        else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
        else this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+16).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength16(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        this._payloadLength = this.consume(2).readUInt16BE(0);
        this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+64).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength64(cb) {
        if (this._bufferedBytes < 8) {
          this._loop = false;
          return;
        }
        const buf = this.consume(8);
        const num = buf.readUInt32BE(0);
        if (num > Math.pow(2, 53 - 32) - 1) {
          const error = this.createError(
            RangeError,
            "Unsupported WebSocket frame: payload length > 2^53 - 1",
            false,
            1009,
            "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"
          );
          cb(error);
          return;
        }
        this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
        this.haveLength(cb);
      }
      /**
       * Payload length has been read.
       *
       * @param {Function} cb Callback
       * @private
       */
      haveLength(cb) {
        if (this._payloadLength && this._opcode < 8) {
          this._totalPayloadLength += this._payloadLength;
          if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
            const error = this.createError(
              RangeError,
              "Max payload size exceeded",
              false,
              1009,
              "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            );
            cb(error);
            return;
          }
        }
        if (this._masked) this._state = GET_MASK;
        else this._state = GET_DATA;
      }
      /**
       * Reads mask bytes.
       *
       * @private
       */
      getMask() {
        if (this._bufferedBytes < 4) {
          this._loop = false;
          return;
        }
        this._mask = this.consume(4);
        this._state = GET_DATA;
      }
      /**
       * Reads data bytes.
       *
       * @param {Function} cb Callback
       * @private
       */
      getData(cb) {
        let data = EMPTY_BUFFER;
        if (this._payloadLength) {
          if (this._bufferedBytes < this._payloadLength) {
            this._loop = false;
            return;
          }
          data = this.consume(this._payloadLength);
          if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) {
            unmask(data, this._mask);
          }
        }
        this._mask = void 0;
        if (this._opcode > 7) {
          this.controlMessage(data, cb);
          return;
        }
        if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
          const error = this.createError(
            RangeError,
            "Too many message fragments",
            false,
            1008,
            "WS_ERR_TOO_MANY_BUFFERED_PARTS"
          );
          cb(error);
          return;
        }
        if (this._compressed) {
          this._state = INFLATING;
          this.decompress(data, cb);
          return;
        }
        if (data.length) {
          this._messageLength = this._totalPayloadLength;
          this._fragments.push(data);
        }
        this.dataMessage(cb);
      }
      /**
       * Decompresses data.
       *
       * @param {Buffer} data Compressed data
       * @param {Function} cb Callback
       * @private
       */
      decompress(data, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        perMessageDeflate.decompress(data, this._fin, (err, buf) => {
          if (err) return cb(err);
          if (buf.length) {
            this._messageLength += buf.length;
            if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
              const error = this.createError(
                RangeError,
                "Max payload size exceeded",
                false,
                1009,
                "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
              );
              cb(error);
              return;
            }
            this._fragments.push(buf);
          }
          this.dataMessage(cb);
          if (this._state === GET_INFO) this.startLoop(cb);
        });
      }
      /**
       * Handles a data message.
       *
       * @param {Function} cb Callback
       * @private
       */
      dataMessage(cb) {
        if (!this._fin) {
          this._state = GET_INFO;
          return;
        }
        const messageLength = this._messageLength;
        const fragments = this._fragments;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._fragmented = 0;
        this._numFragments = 0;
        this._fragments = [];
        if (this._opcode === 2) {
          let data;
          if (this._binaryType === "nodebuffer") {
            data = concat(fragments, messageLength);
          } else if (this._binaryType === "arraybuffer") {
            data = toArrayBuffer(concat(fragments, messageLength));
          } else if (this._binaryType === "blob") {
            data = new Blob(fragments);
          } else {
            data = fragments;
          }
          if (this._allowSynchronousEvents) {
            this.emit("message", data, true);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", data, true);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        } else {
          const buf = concat(fragments, messageLength);
          if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
            const error = this.createError(
              Error,
              "invalid UTF-8 sequence",
              true,
              1007,
              "WS_ERR_INVALID_UTF8"
            );
            cb(error);
            return;
          }
          if (this._state === INFLATING || this._allowSynchronousEvents) {
            this.emit("message", buf, false);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", buf, false);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        }
      }
      /**
       * Handles a control message.
       *
       * @param {Buffer} data Data to handle
       * @return {(Error|RangeError|undefined)} A possible error
       * @private
       */
      controlMessage(data, cb) {
        if (this._opcode === 8) {
          if (data.length === 0) {
            this._loop = false;
            this.emit("conclude", 1005, EMPTY_BUFFER);
            this.end();
          } else {
            const code = data.readUInt16BE(0);
            if (!isValidStatusCode(code)) {
              const error = this.createError(
                RangeError,
                `invalid status code ${code}`,
                true,
                1002,
                "WS_ERR_INVALID_CLOSE_CODE"
              );
              cb(error);
              return;
            }
            const buf = new FastBuffer(
              data.buffer,
              data.byteOffset + 2,
              data.length - 2
            );
            if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
              const error = this.createError(
                Error,
                "invalid UTF-8 sequence",
                true,
                1007,
                "WS_ERR_INVALID_UTF8"
              );
              cb(error);
              return;
            }
            this._loop = false;
            this.emit("conclude", code, buf);
            this.end();
          }
          this._state = GET_INFO;
          return;
        }
        if (this._allowSynchronousEvents) {
          this.emit(this._opcode === 9 ? "ping" : "pong", data);
          this._state = GET_INFO;
        } else {
          this._state = DEFER_EVENT;
          setImmediate(() => {
            this.emit(this._opcode === 9 ? "ping" : "pong", data);
            this._state = GET_INFO;
            this.startLoop(cb);
          });
        }
      }
      /**
       * Builds an error object.
       *
       * @param {function(new:Error|RangeError)} ErrorCtor The error constructor
       * @param {String} message The error message
       * @param {Boolean} prefix Specifies whether or not to add a default prefix to
       *     `message`
       * @param {Number} statusCode The status code
       * @param {String} errorCode The exposed error code
       * @return {(Error|RangeError)} The error
       * @private
       */
      createError(ErrorCtor, message, prefix, statusCode, errorCode) {
        this._loop = false;
        this._errored = true;
        const err = new ErrorCtor(
          prefix ? `Invalid WebSocket frame: ${message}` : message
        );
        Error.captureStackTrace(err, this.createError);
        err.code = errorCode;
        err[kStatusCode] = statusCode;
        return err;
      }
    };
    module.exports = Receiver2;
  }
});

// node_modules/ws/lib/sender.js
var require_sender = __commonJS({
  "node_modules/ws/lib/sender.js"(exports, module) {
    "use strict";
    var { Duplex } = __require("stream");
    var { randomFillSync } = __require("crypto");
    var {
      types: { isUint8Array }
    } = __require("util");
    var PerMessageDeflate2 = require_permessage_deflate();
    var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
    var { isBlob, isValidStatusCode } = require_validation();
    var { mask: applyMask, toBuffer } = require_buffer_util();
    var kByteLength = /* @__PURE__ */ Symbol("kByteLength");
    var maskBuffer = Buffer.alloc(4);
    var RANDOM_POOL_SIZE = 8 * 1024;
    var randomPool;
    var randomPoolPointer = RANDOM_POOL_SIZE;
    var DEFAULT = 0;
    var DEFLATING = 1;
    var GET_BLOB_DATA = 2;
    var Sender2 = class _Sender {
      /**
       * Creates a Sender instance.
       *
       * @param {Duplex} socket The connection socket
       * @param {Object} [extensions] An object containing the negotiated extensions
       * @param {Function} [generateMask] The function used to generate the masking
       *     key
       */
      constructor(socket, extensions, generateMask) {
        this._extensions = extensions || {};
        if (generateMask) {
          this._generateMask = generateMask;
          this._maskBuffer = Buffer.alloc(4);
        }
        this._socket = socket;
        this._firstFragment = true;
        this._compress = false;
        this._bufferedBytes = 0;
        this._queue = [];
        this._state = DEFAULT;
        this.onerror = NOOP;
        this[kWebSocket] = void 0;
      }
      /**
       * Frames a piece of data according to the HyBi WebSocket protocol.
       *
       * @param {(Buffer|String)} data The data to frame
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @return {(Buffer|String)[]} The framed data
       * @public
       */
      static frame(data, options) {
        let mask;
        let merge = false;
        let offset = 2;
        let skipMasking = false;
        if (options.mask) {
          mask = options.maskBuffer || maskBuffer;
          if (options.generateMask) {
            options.generateMask(mask);
          } else {
            if (randomPoolPointer === RANDOM_POOL_SIZE) {
              if (randomPool === void 0) {
                randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
              }
              randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
              randomPoolPointer = 0;
            }
            mask[0] = randomPool[randomPoolPointer++];
            mask[1] = randomPool[randomPoolPointer++];
            mask[2] = randomPool[randomPoolPointer++];
            mask[3] = randomPool[randomPoolPointer++];
          }
          skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
          offset = 6;
        }
        let dataLength;
        if (typeof data === "string") {
          if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) {
            dataLength = options[kByteLength];
          } else {
            data = Buffer.from(data);
            dataLength = data.length;
          }
        } else {
          dataLength = data.length;
          merge = options.mask && options.readOnly && !skipMasking;
        }
        let payloadLength = dataLength;
        if (dataLength >= 65536) {
          offset += 8;
          payloadLength = 127;
        } else if (dataLength > 125) {
          offset += 2;
          payloadLength = 126;
        }
        const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
        target[0] = options.fin ? options.opcode | 128 : options.opcode;
        if (options.rsv1) target[0] |= 64;
        target[1] = payloadLength;
        if (payloadLength === 126) {
          target.writeUInt16BE(dataLength, 2);
        } else if (payloadLength === 127) {
          target[2] = target[3] = 0;
          target.writeUIntBE(dataLength, 4, 6);
        }
        if (!options.mask) {
          return dataLength ? [target, data] : [target];
        }
        target[1] |= 128;
        target[offset - 4] = mask[0];
        target[offset - 3] = mask[1];
        target[offset - 2] = mask[2];
        target[offset - 1] = mask[3];
        if (!dataLength) return [target];
        if (skipMasking) return [target, data];
        if (merge) {
          applyMask(data, mask, target, offset, dataLength);
          return [target];
        }
        applyMask(data, mask, data, 0, dataLength);
        return [target, data];
      }
      /**
       * Sends a close message to the other peer.
       *
       * @param {Number} [code] The status code component of the body
       * @param {(String|Buffer)} [data] The message component of the body
       * @param {Boolean} [mask=false] Specifies whether or not to mask the message
       * @param {Function} [cb] Callback
       * @public
       */
      close(code, data, mask, cb) {
        let buf;
        if (code === void 0) {
          buf = EMPTY_BUFFER;
        } else if (typeof code !== "number" || !isValidStatusCode(code)) {
          throw new TypeError("First argument must be a valid error code number");
        } else if (data === void 0 || !data.length) {
          buf = Buffer.allocUnsafe(2);
          buf.writeUInt16BE(code, 0);
        } else {
          const length = Buffer.byteLength(data);
          if (length > 123) {
            throw new RangeError("The message must not be greater than 123 bytes");
          }
          buf = Buffer.allocUnsafe(2 + length);
          buf.writeUInt16BE(code, 0);
          if (typeof data === "string") {
            buf.write(data, 2);
          } else if (isUint8Array(data)) {
            buf.set(data, 2);
          } else {
            throw new TypeError("Second argument must be a string or a Uint8Array");
          }
        }
        const options = {
          [kByteLength]: buf.length,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 8,
          readOnly: false,
          rsv1: false
        };
        if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, buf, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(buf, options), cb);
        }
      }
      /**
       * Sends a ping message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      ping(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 9,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a pong message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      pong(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 10,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a data message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Object} options Options object
       * @param {Boolean} [options.binary=false] Specifies whether `data` is binary
       *     or text
       * @param {Boolean} [options.compress=false] Specifies whether or not to
       *     compress `data`
       * @param {Boolean} [options.fin=false] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Function} [cb] Callback
       * @public
       */
      send(data, options, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        let opcode = options.binary ? 2 : 1;
        let rsv1 = options.compress;
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (this._firstFragment) {
          this._firstFragment = false;
          if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) {
            rsv1 = byteLength >= perMessageDeflate._threshold;
          }
          this._compress = rsv1;
        } else {
          rsv1 = false;
          opcode = 0;
        }
        if (options.fin) this._firstFragment = true;
        const opts = {
          [kByteLength]: byteLength,
          fin: options.fin,
          generateMask: this._generateMask,
          mask: options.mask,
          maskBuffer: this._maskBuffer,
          opcode,
          readOnly,
          rsv1
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, this._compress, opts, cb]);
          } else {
            this.getBlobData(data, this._compress, opts, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, this._compress, opts, cb]);
        } else {
          this.dispatch(data, this._compress, opts, cb);
        }
      }
      /**
       * Gets the contents of a blob as binary data.
       *
       * @param {Blob} blob The blob
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     the data
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      getBlobData(blob, compress, options, cb) {
        this._bufferedBytes += options[kByteLength];
        this._state = GET_BLOB_DATA;
        blob.arrayBuffer().then((arrayBuffer) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while the blob was being read"
            );
            process.nextTick(callCallbacks, this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          const data = toBuffer(arrayBuffer);
          if (!compress) {
            this._state = DEFAULT;
            this.sendFrame(_Sender.frame(data, options), cb);
            this.dequeue();
          } else {
            this.dispatch(data, compress, options, cb);
          }
        }).catch((err) => {
          process.nextTick(onError, this, err, cb);
        });
      }
      /**
       * Dispatches a message.
       *
       * @param {(Buffer|String)} data The message to send
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     `data`
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      dispatch(data, compress, options, cb) {
        if (!compress) {
          this.sendFrame(_Sender.frame(data, options), cb);
          return;
        }
        const perMessageDeflate = this._extensions[PerMessageDeflate2.extensionName];
        this._bufferedBytes += options[kByteLength];
        this._state = DEFLATING;
        perMessageDeflate.compress(data, options.fin, (_, buf) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while data was being compressed"
            );
            callCallbacks(this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          this._state = DEFAULT;
          options.readOnly = false;
          this.sendFrame(_Sender.frame(buf, options), cb);
          this.dequeue();
        });
      }
      /**
       * Executes queued send operations.
       *
       * @private
       */
      dequeue() {
        while (this._state === DEFAULT && this._queue.length) {
          const params = this._queue.shift();
          this._bufferedBytes -= params[3][kByteLength];
          Reflect.apply(params[0], this, params.slice(1));
        }
      }
      /**
       * Enqueues a send operation.
       *
       * @param {Array} params Send operation parameters.
       * @private
       */
      enqueue(params) {
        this._bufferedBytes += params[3][kByteLength];
        this._queue.push(params);
      }
      /**
       * Sends a frame.
       *
       * @param {(Buffer | String)[]} list The frame to send
       * @param {Function} [cb] Callback
       * @private
       */
      sendFrame(list, cb) {
        if (list.length === 2) {
          this._socket.cork();
          this._socket.write(list[0]);
          this._socket.write(list[1], cb);
          this._socket.uncork();
        } else {
          this._socket.write(list[0], cb);
        }
      }
    };
    module.exports = Sender2;
    function callCallbacks(sender, err, cb) {
      if (typeof cb === "function") cb(err);
      for (let i = 0; i < sender._queue.length; i++) {
        const params = sender._queue[i];
        const callback = params[params.length - 1];
        if (typeof callback === "function") callback(err);
      }
    }
    function onError(sender, err, cb) {
      callCallbacks(sender, err, cb);
      sender.onerror(err);
    }
  }
});

// node_modules/ws/lib/event-target.js
var require_event_target = __commonJS({
  "node_modules/ws/lib/event-target.js"(exports, module) {
    "use strict";
    var { kForOnEventAttribute, kListener } = require_constants();
    var kCode = /* @__PURE__ */ Symbol("kCode");
    var kData = /* @__PURE__ */ Symbol("kData");
    var kError = /* @__PURE__ */ Symbol("kError");
    var kMessage = /* @__PURE__ */ Symbol("kMessage");
    var kReason = /* @__PURE__ */ Symbol("kReason");
    var kTarget = /* @__PURE__ */ Symbol("kTarget");
    var kType = /* @__PURE__ */ Symbol("kType");
    var kWasClean = /* @__PURE__ */ Symbol("kWasClean");
    var Event = class {
      /**
       * Create a new `Event`.
       *
       * @param {String} type The name of the event
       * @throws {TypeError} If the `type` argument is not specified
       */
      constructor(type) {
        this[kTarget] = null;
        this[kType] = type;
      }
      /**
       * @type {*}
       */
      get target() {
        return this[kTarget];
      }
      /**
       * @type {String}
       */
      get type() {
        return this[kType];
      }
    };
    Object.defineProperty(Event.prototype, "target", { enumerable: true });
    Object.defineProperty(Event.prototype, "type", { enumerable: true });
    var CloseEvent = class extends Event {
      /**
       * Create a new `CloseEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {Number} [options.code=0] The status code explaining why the
       *     connection was closed
       * @param {String} [options.reason=''] A human-readable string explaining why
       *     the connection was closed
       * @param {Boolean} [options.wasClean=false] Indicates whether or not the
       *     connection was cleanly closed
       */
      constructor(type, options = {}) {
        super(type);
        this[kCode] = options.code === void 0 ? 0 : options.code;
        this[kReason] = options.reason === void 0 ? "" : options.reason;
        this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
      }
      /**
       * @type {Number}
       */
      get code() {
        return this[kCode];
      }
      /**
       * @type {String}
       */
      get reason() {
        return this[kReason];
      }
      /**
       * @type {Boolean}
       */
      get wasClean() {
        return this[kWasClean];
      }
    };
    Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
    var ErrorEvent = class extends Event {
      /**
       * Create a new `ErrorEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.error=null] The error that generated this event
       * @param {String} [options.message=''] The error message
       */
      constructor(type, options = {}) {
        super(type);
        this[kError] = options.error === void 0 ? null : options.error;
        this[kMessage] = options.message === void 0 ? "" : options.message;
      }
      /**
       * @type {*}
       */
      get error() {
        return this[kError];
      }
      /**
       * @type {String}
       */
      get message() {
        return this[kMessage];
      }
    };
    Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
    Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
    var MessageEvent = class extends Event {
      /**
       * Create a new `MessageEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.data=null] The message content
       */
      constructor(type, options = {}) {
        super(type);
        this[kData] = options.data === void 0 ? null : options.data;
      }
      /**
       * @type {*}
       */
      get data() {
        return this[kData];
      }
    };
    Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
    var EventTarget = {
      /**
       * Register an event listener.
       *
       * @param {String} type A string representing the event type to listen for
       * @param {(Function|Object)} handler The listener to add
       * @param {Object} [options] An options object specifies characteristics about
       *     the event listener
       * @param {Boolean} [options.once=false] A `Boolean` indicating that the
       *     listener should be invoked at most once after being added. If `true`,
       *     the listener would be automatically removed when invoked.
       * @public
       */
      addEventListener(type, handler, options = {}) {
        for (const listener of this.listeners(type)) {
          if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            return;
          }
        }
        let wrapper;
        if (type === "message") {
          wrapper = function onMessage(data, isBinary) {
            const event = new MessageEvent("message", {
              data: isBinary ? data : data.toString()
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "close") {
          wrapper = function onClose(code, message) {
            const event = new CloseEvent("close", {
              code,
              reason: message.toString(),
              wasClean: this._closeFrameReceived && this._closeFrameSent
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "error") {
          wrapper = function onError(error) {
            const event = new ErrorEvent("error", {
              error,
              message: error.message
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "open") {
          wrapper = function onOpen() {
            const event = new Event("open");
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else {
          return;
        }
        wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
        wrapper[kListener] = handler;
        if (options.once) {
          this.once(type, wrapper);
        } else {
          this.on(type, wrapper);
        }
      },
      /**
       * Remove an event listener.
       *
       * @param {String} type A string representing the event type to remove
       * @param {(Function|Object)} handler The listener to remove
       * @public
       */
      removeEventListener(type, handler) {
        for (const listener of this.listeners(type)) {
          if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            this.removeListener(type, listener);
            break;
          }
        }
      }
    };
    module.exports = {
      CloseEvent,
      ErrorEvent,
      Event,
      EventTarget,
      MessageEvent
    };
    function callListener(listener, thisArg, event) {
      if (typeof listener === "object" && listener.handleEvent) {
        listener.handleEvent.call(listener, event);
      } else {
        listener.call(thisArg, event);
      }
    }
  }
});

// node_modules/ws/lib/extension.js
var require_extension = __commonJS({
  "node_modules/ws/lib/extension.js"(exports, module) {
    "use strict";
    var { tokenChars } = require_validation();
    function push(dest, name, elem) {
      if (dest[name] === void 0) dest[name] = [elem];
      else dest[name].push(elem);
    }
    function parse(header) {
      const offers = /* @__PURE__ */ Object.create(null);
      let params = /* @__PURE__ */ Object.create(null);
      let mustUnescape = false;
      let isEscaping = false;
      let inQuotes = false;
      let extensionName;
      let paramName;
      let start = -1;
      let code = -1;
      let end = -1;
      let i = 0;
      for (; i < header.length; i++) {
        code = header.charCodeAt(i);
        if (extensionName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (i !== 0 && (code === 32 || code === 9)) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            const name = header.slice(start, end);
            if (code === 44) {
              push(offers, name, params);
              params = /* @__PURE__ */ Object.create(null);
            } else {
              extensionName = name;
            }
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else if (paramName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (code === 32 || code === 9) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            push(params, header.slice(start, end), true);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            start = end = -1;
          } else if (code === 61 && start !== -1 && end === -1) {
            paramName = header.slice(start, i);
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else {
          if (isEscaping) {
            if (tokenChars[code] !== 1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (start === -1) start = i;
            else if (!mustUnescape) mustUnescape = true;
            isEscaping = false;
          } else if (inQuotes) {
            if (tokenChars[code] === 1) {
              if (start === -1) start = i;
            } else if (code === 34 && start !== -1) {
              inQuotes = false;
              end = i;
            } else if (code === 92) {
              isEscaping = true;
            } else {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
          } else if (code === 34 && header.charCodeAt(i - 1) === 61) {
            inQuotes = true;
          } else if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (start !== -1 && (code === 32 || code === 9)) {
            if (end === -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            let value = header.slice(start, end);
            if (mustUnescape) {
              value = value.replace(/\\/g, "");
              mustUnescape = false;
            }
            push(params, paramName, value);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            paramName = void 0;
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        }
      }
      if (start === -1 || inQuotes || code === 32 || code === 9) {
        throw new SyntaxError("Unexpected end of input");
      }
      if (end === -1) end = i;
      const token = header.slice(start, end);
      if (extensionName === void 0) {
        push(offers, token, params);
      } else {
        if (paramName === void 0) {
          push(params, token, true);
        } else if (mustUnescape) {
          push(params, paramName, token.replace(/\\/g, ""));
        } else {
          push(params, paramName, token);
        }
        push(offers, extensionName, params);
      }
      return offers;
    }
    function format(extensions) {
      return Object.keys(extensions).map((extension2) => {
        let configurations = extensions[extension2];
        if (!Array.isArray(configurations)) configurations = [configurations];
        return configurations.map((params) => {
          return [extension2].concat(
            Object.keys(params).map((k) => {
              let values = params[k];
              if (!Array.isArray(values)) values = [values];
              return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
            })
          ).join("; ");
        }).join(", ");
      }).join(", ");
    }
    module.exports = { format, parse };
  }
});

// node_modules/ws/lib/websocket.js
var require_websocket = __commonJS({
  "node_modules/ws/lib/websocket.js"(exports, module) {
    "use strict";
    var EventEmitter = __require("events");
    var https = __require("https");
    var http2 = __require("http");
    var net = __require("net");
    var querystring = __require("querystring");
    var tls = __require("tls");
    var { randomBytes, createHash } = __require("crypto");
    var { Duplex, Readable } = __require("stream");
    var { URL: URL2 } = __require("url");
    var PerMessageDeflate2 = require_permessage_deflate();
    var Receiver2 = require_receiver();
    var Sender2 = require_sender();
    var { isBlob } = require_validation();
    var {
      BINARY_TYPES,
      CLOSE_TIMEOUT,
      EMPTY_BUFFER,
      GUID,
      kForOnEventAttribute,
      kListener,
      kStatusCode,
      kWebSocket,
      NOOP
    } = require_constants();
    var {
      EventTarget: { addEventListener, removeEventListener }
    } = require_event_target();
    var { format, parse } = require_extension();
    var { toBuffer } = require_buffer_util();
    var kAborted = /* @__PURE__ */ Symbol("kAborted");
    var protocolVersions = [8, 13];
    var readyStates = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];
    var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
    var WebSocket2 = class _WebSocket extends EventEmitter {
      /**
       * Create a new `WebSocket`.
       *
       * @param {(String|URL)} address The URL to which to connect
       * @param {(String|String[])} [protocols] The subprotocols
       * @param {Object} [options] Connection options
       */
      constructor(address, protocols, options) {
        super();
        this._binaryType = BINARY_TYPES[0];
        this._closeCode = 1006;
        this._closeFrameReceived = false;
        this._closeFrameSent = false;
        this._closeMessage = EMPTY_BUFFER;
        this._closeTimer = null;
        this._errorEmitted = false;
        this._extensions = {};
        this._paused = false;
        this._protocol = "";
        this._readyState = _WebSocket.CONNECTING;
        this._receiver = null;
        this._sender = null;
        this._socket = null;
        if (address !== null) {
          this._bufferedAmount = 0;
          this._isServer = false;
          this._redirects = 0;
          if (protocols === void 0) {
            if (!options || options.protocols === void 0) {
              protocols = [];
            } else if (Array.isArray(options.protocols)) {
              protocols = options.protocols;
            } else {
              protocols = [options.protocols];
            }
          } else if (!Array.isArray(protocols)) {
            if (typeof protocols === "object" && protocols !== null) {
              options = protocols;
              if (options.protocols === void 0) {
                protocols = [];
              } else if (Array.isArray(options.protocols)) {
                protocols = options.protocols;
              } else {
                protocols = [options.protocols];
              }
            } else {
              protocols = [protocols];
            }
          }
          options = initAsClient(this, address, protocols, options);
        } else {
          this._isServer = true;
        }
        if (options.autoPong) {
          this._autoPong = true;
          this._autoPongComplete = () => autoPongComplete(this);
          this._pendingAutoPongs = 0;
          this._maxPendingAutoPongs = options.maxPendingAutoPongs | 0;
        }
        this._closeTimeout = options.closeTimeout;
      }
      /**
       * For historical reasons, the custom "nodebuffer" type is used by the default
       * instead of "blob".
       *
       * @type {String}
       */
      get binaryType() {
        return this._binaryType;
      }
      set binaryType(type) {
        if (!BINARY_TYPES.includes(type)) return;
        this._binaryType = type;
        if (this._receiver) this._receiver._binaryType = type;
      }
      /**
       * @type {Number}
       */
      get bufferedAmount() {
        if (!this._socket) return this._bufferedAmount;
        return this._socket._writableState.length + this._sender._bufferedBytes;
      }
      /**
       * @type {String}
       */
      get extensions() {
        return Object.keys(this._extensions).join();
      }
      /**
       * @type {Boolean}
       */
      get isPaused() {
        return this._paused;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onclose() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onerror() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onopen() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onmessage() {
        return null;
      }
      /**
       * @type {String}
       */
      get protocol() {
        return this._protocol;
      }
      /**
       * @type {Number}
       */
      get readyState() {
        return this._readyState;
      }
      /**
       * @type {String}
       */
      get url() {
        return this._url;
      }
      /**
       * Set up the socket and the internal resources.
       *
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Object} options Options object
       * @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message size
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @private
       */
      setSocket(socket, head, options) {
        const receiver = new Receiver2({
          allowSynchronousEvents: options.allowSynchronousEvents,
          binaryType: this.binaryType,
          extensions: this._extensions,
          isServer: this._isServer,
          maxBufferedChunks: options.maxBufferedChunks,
          maxFragments: options.maxFragments,
          maxPayload: options.maxPayload,
          skipUTF8Validation: options.skipUTF8Validation
        });
        const sender = new Sender2(socket, this._extensions, options.generateMask);
        this._receiver = receiver;
        this._sender = sender;
        this._socket = socket;
        receiver[kWebSocket] = this;
        sender[kWebSocket] = this;
        socket[kWebSocket] = this;
        receiver.on("conclude", receiverOnConclude);
        receiver.on("drain", receiverOnDrain);
        receiver.on("error", receiverOnError);
        receiver.on("message", receiverOnMessage);
        receiver.on("ping", receiverOnPing);
        receiver.on("pong", receiverOnPong);
        sender.onerror = senderOnError;
        if (socket.setTimeout) socket.setTimeout(0);
        if (socket.setNoDelay) socket.setNoDelay();
        if (head.length > 0) socket.unshift(head);
        socket.on("close", socketOnClose);
        socket.on("data", socketOnData);
        socket.on("end", socketOnEnd);
        socket.on("error", socketOnError);
        this._readyState = _WebSocket.OPEN;
        this.emit("open");
      }
      /**
       * Emit the `'close'` event.
       *
       * @private
       */
      emitClose() {
        if (!this._socket) {
          this._readyState = _WebSocket.CLOSED;
          this.emit("close", this._closeCode, this._closeMessage);
          return;
        }
        if (this._extensions[PerMessageDeflate2.extensionName]) {
          this._extensions[PerMessageDeflate2.extensionName].cleanup();
        }
        this._receiver.removeAllListeners();
        this._readyState = _WebSocket.CLOSED;
        this.emit("close", this._closeCode, this._closeMessage);
      }
      /**
       * Start a closing handshake.
       *
       *          +----------+   +-----------+   +----------+
       *     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
       *    |     +----------+   +-----------+   +----------+     |
       *          +----------+   +-----------+         |
       * CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
       *          +----------+   +-----------+   |
       *    |           |                        |   +---+        |
       *                +------------------------+-->|fin| - - - -
       *    |         +---+                      |   +---+
       *     - - - - -|fin|<---------------------+
       *              +---+
       *
       * @param {Number} [code] Status code explaining why the connection is closing
       * @param {(String|Buffer)} [data] The reason why the connection is
       *     closing
       * @public
       */
      close(code, data) {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this.readyState === _WebSocket.CLOSING) {
          if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) {
            this._socket.end();
          }
          return;
        }
        this._sender.close(code, data, !this._isServer, (err) => {
          if (err) return;
          this._closeFrameSent = true;
          if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) {
            this._socket.end();
          }
        });
        this._readyState = _WebSocket.CLOSING;
        setCloseTimer(this);
      }
      /**
       * Pause the socket.
       *
       * @public
       */
      pause() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = true;
        this._socket.pause();
      }
      /**
       * Send a ping.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the ping is sent
       * @public
       */
      ping(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.ping(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Send a pong.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the pong is sent
       * @public
       */
      pong(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.pong(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Resume the socket.
       *
       * @public
       */
      resume() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = false;
        if (!this._receiver._writableState.needDrain) this._socket.resume();
      }
      /**
       * Send a data message.
       *
       * @param {*} data The message to send
       * @param {Object} [options] Options object
       * @param {Boolean} [options.binary] Specifies whether `data` is binary or
       *     text
       * @param {Boolean} [options.compress] Specifies whether or not to compress
       *     `data`
       * @param {Boolean} [options.fin=true] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when data is written out
       * @public
       */
      send(data, options, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof options === "function") {
          cb = options;
          options = {};
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        const opts = {
          binary: typeof data !== "string",
          mask: !this._isServer,
          compress: true,
          fin: true,
          ...options
        };
        if (!this._extensions[PerMessageDeflate2.extensionName]) {
          opts.compress = false;
        }
        this._sender.send(data || EMPTY_BUFFER, opts, cb);
      }
      /**
       * Forcibly close the connection.
       *
       * @public
       */
      terminate() {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this._socket) {
          this._readyState = _WebSocket.CLOSING;
          this._socket.destroy();
        }
      }
    };
    Object.defineProperty(WebSocket2, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2.prototype, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket2, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2.prototype, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket2, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket2, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    Object.defineProperty(WebSocket2.prototype, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    [
      "binaryType",
      "bufferedAmount",
      "extensions",
      "isPaused",
      "protocol",
      "readyState",
      "url"
    ].forEach((property) => {
      Object.defineProperty(WebSocket2.prototype, property, { enumerable: true });
    });
    ["open", "error", "close", "message"].forEach((method) => {
      Object.defineProperty(WebSocket2.prototype, `on${method}`, {
        enumerable: true,
        get() {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) return listener[kListener];
          }
          return null;
        },
        set(handler) {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) {
              this.removeListener(method, listener);
              break;
            }
          }
          if (typeof handler !== "function") return;
          this.addEventListener(method, handler, {
            [kForOnEventAttribute]: true
          });
        }
      });
    });
    WebSocket2.prototype.addEventListener = addEventListener;
    WebSocket2.prototype.removeEventListener = removeEventListener;
    module.exports = WebSocket2;
    function initAsClient(websocket, address, protocols, options) {
      const opts = {
        allowSynchronousEvents: true,
        autoPong: true,
        closeTimeout: CLOSE_TIMEOUT,
        protocolVersion: protocolVersions[1],
        maxBufferedChunks: 256 * 1024,
        maxFragments: 16 * 1024,
        maxPayload: 100 * 1024 * 1024,
        maxPendingAutoPongs: 60,
        skipUTF8Validation: false,
        perMessageDeflate: true,
        followRedirects: false,
        maxRedirects: 10,
        ...options,
        socketPath: void 0,
        hostname: void 0,
        protocol: void 0,
        protocols: void 0,
        timeout: void 0,
        method: "GET",
        host: void 0,
        path: void 0,
        port: void 0
      };
      if (!protocolVersions.includes(opts.protocolVersion)) {
        throw new RangeError(
          `Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`
        );
      }
      let parsedUrl;
      if (address instanceof URL2) {
        parsedUrl = address;
      } else {
        try {
          parsedUrl = new URL2(address);
        } catch {
          throw new SyntaxError(`Invalid URL: ${address}`);
        }
      }
      if (parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:") {
        parsedUrl = new URL2(parsedUrl);
        parsedUrl.protocol = parsedUrl.protocol === "http:" ? "ws:" : "wss:";
      }
      websocket._url = parsedUrl.href;
      const isSecure = parsedUrl.protocol === "wss:";
      const isIpcUrl = parsedUrl.protocol === "ws+unix:";
      let invalidUrlMessage;
      if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) {
        invalidUrlMessage = `The URL's protocol must be one of "ws:", "wss:", "http:", "https:", or "ws+unix:"`;
      } else if (isIpcUrl && !parsedUrl.pathname) {
        invalidUrlMessage = "The URL's pathname is empty";
      } else if (parsedUrl.hash) {
        invalidUrlMessage = "The URL contains a fragment identifier";
      }
      if (invalidUrlMessage) {
        const err = new SyntaxError(invalidUrlMessage);
        if (websocket._redirects === 0) {
          throw err;
        } else {
          emitErrorAndClose(websocket, err);
          return;
        }
      }
      const defaultPort = isSecure ? 443 : 80;
      const key = randomBytes(16).toString("base64");
      const request = isSecure ? https.request : http2.request;
      const protocolSet = /* @__PURE__ */ new Set();
      let perMessageDeflate;
      opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
      opts.defaultPort = opts.defaultPort || defaultPort;
      opts.port = parsedUrl.port || defaultPort;
      opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
      opts.headers = {
        ...opts.headers,
        "Sec-WebSocket-Version": opts.protocolVersion,
        "Sec-WebSocket-Key": key,
        Connection: "Upgrade",
        Upgrade: "websocket"
      };
      opts.path = parsedUrl.pathname + parsedUrl.search;
      opts.timeout = opts.handshakeTimeout;
      if (opts.perMessageDeflate) {
        perMessageDeflate = new PerMessageDeflate2({
          ...opts.perMessageDeflate,
          isServer: false,
          maxPayload: opts.maxPayload
        });
        opts.headers["Sec-WebSocket-Extensions"] = format({
          [PerMessageDeflate2.extensionName]: perMessageDeflate.offer()
        });
      }
      if (protocols.length) {
        for (const protocol of protocols) {
          if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) {
            throw new SyntaxError(
              "An invalid or duplicated subprotocol was specified"
            );
          }
          protocolSet.add(protocol);
        }
        opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
      }
      if (opts.origin) {
        if (opts.protocolVersion < 13) {
          opts.headers["Sec-WebSocket-Origin"] = opts.origin;
        } else {
          opts.headers.Origin = opts.origin;
        }
      }
      if (parsedUrl.username || parsedUrl.password) {
        const username = querystring.unescape(parsedUrl.username);
        const password = querystring.unescape(parsedUrl.password);
        opts.auth = `${username}:${password}`;
      }
      if (isIpcUrl) {
        const i = opts.path.indexOf(":");
        if (i === -1) {
          opts.socketPath = opts.path;
          opts.path = "";
        } else {
          opts.socketPath = opts.path.slice(0, i);
          opts.path = opts.path.slice(i + 1);
        }
      }
      let req;
      if (opts.followRedirects) {
        if (websocket._redirects === 0) {
          websocket._originalIpc = isIpcUrl;
          websocket._originalSecure = isSecure;
          websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
          const headers = options && options.headers;
          options = { ...options, headers: {} };
          if (headers) {
            for (const [key2, value] of Object.entries(headers)) {
              options.headers[key2.toLowerCase()] = value;
            }
          }
        } else if (websocket.listenerCount("redirect") === 0) {
          const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
          if (!isSameHost || websocket._originalSecure && !isSecure) {
            delete opts.headers.authorization;
            delete opts.headers.cookie;
            if (!isSameHost) delete opts.headers.host;
            opts.auth = void 0;
          }
        }
        if (opts.auth && !options.headers.authorization) {
          options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
        }
        try {
          req = websocket._req = request(opts);
        } catch (err) {
          if (websocket._redirects === 0) throw err;
          emitErrorAndClose(websocket, err);
          return;
        }
        if (websocket._redirects) {
          websocket.emit("redirect", websocket.url, req);
        }
      } else {
        req = websocket._req = request(opts);
      }
      if (opts.timeout) {
        req.on("timeout", () => {
          abortHandshake(websocket, req, "Opening handshake has timed out");
        });
      }
      req.on("error", (err) => {
        if (req === null || req[kAborted]) return;
        req = websocket._req = null;
        emitErrorAndClose(websocket, err);
      });
      req.on("response", (res) => {
        const location = res.headers.location;
        const statusCode = res.statusCode;
        if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
          if (++websocket._redirects > opts.maxRedirects) {
            abortHandshake(websocket, req, "Maximum redirects exceeded");
            return;
          }
          req.abort();
          let addr;
          try {
            addr = new URL2(location, address);
          } catch (e) {
            const err = new SyntaxError(`Invalid URL: ${location}`);
            emitErrorAndClose(websocket, err);
            return;
          }
          initAsClient(websocket, addr, protocols, options);
        } else if (!websocket.emit("unexpected-response", req, res)) {
          abortHandshake(
            websocket,
            req,
            `Unexpected server response: ${res.statusCode}`
          );
        }
      });
      req.on("upgrade", (res, socket, head) => {
        websocket.emit("upgrade", res);
        if (websocket.readyState !== WebSocket2.CONNECTING) return;
        req = websocket._req = null;
        const upgrade = res.headers.upgrade;
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          abortHandshake(websocket, socket, "Invalid Upgrade header");
          return;
        }
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        if (res.headers["sec-websocket-accept"] !== digest) {
          abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
          return;
        }
        const serverProt = res.headers["sec-websocket-protocol"];
        let protError;
        if (serverProt !== void 0) {
          if (!protocolSet.size) {
            protError = "Server sent a subprotocol but none was requested";
          } else if (!protocolSet.has(serverProt)) {
            protError = "Server sent an invalid subprotocol";
          }
        } else if (protocolSet.size) {
          protError = "Server sent no subprotocol";
        }
        if (protError) {
          abortHandshake(websocket, socket, protError);
          return;
        }
        if (serverProt) websocket._protocol = serverProt;
        const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
        if (secWebSocketExtensions !== void 0) {
          if (!perMessageDeflate) {
            const message = "Server sent a Sec-WebSocket-Extensions header but no extension was requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          let extensions;
          try {
            extensions = parse(secWebSocketExtensions);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          const extensionNames = Object.keys(extensions);
          if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate2.extensionName) {
            const message = "Server indicated an extension that was not requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          try {
            perMessageDeflate.accept(extensions[PerMessageDeflate2.extensionName]);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          websocket._extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
        }
        websocket.setSocket(socket, head, {
          allowSynchronousEvents: opts.allowSynchronousEvents,
          generateMask: opts.generateMask,
          maxBufferedChunks: opts.maxBufferedChunks,
          maxFragments: opts.maxFragments,
          maxPayload: opts.maxPayload,
          skipUTF8Validation: opts.skipUTF8Validation
        });
      });
      if (opts.finishRequest) {
        opts.finishRequest(req, websocket);
      } else {
        req.end();
      }
      return opts;
    }
    function emitErrorAndClose(websocket, err) {
      websocket._readyState = WebSocket2.CLOSING;
      websocket._errorEmitted = true;
      websocket.emit("error", err);
      websocket.emitClose();
    }
    function netConnect(options) {
      options.path = options.socketPath;
      return net.connect(options);
    }
    function tlsConnect(options) {
      options.path = void 0;
      if (!options.servername && options.servername !== "") {
        options.servername = net.isIP(options.host) ? "" : options.host;
      }
      return tls.connect(options);
    }
    function abortHandshake(websocket, stream, message) {
      websocket._readyState = WebSocket2.CLOSING;
      const err = new Error(message);
      Error.captureStackTrace(err, abortHandshake);
      if (stream.setHeader) {
        stream[kAborted] = true;
        stream.abort();
        if (stream.socket && !stream.socket.destroyed) {
          stream.socket.destroy();
        }
        process.nextTick(emitErrorAndClose, websocket, err);
      } else {
        stream.destroy(err);
        stream.once("error", websocket.emit.bind(websocket, "error"));
        stream.once("close", websocket.emitClose.bind(websocket));
      }
    }
    function sendAfterClose(websocket, data, cb) {
      if (data) {
        const length = isBlob(data) ? data.size : toBuffer(data).length;
        if (websocket._socket) websocket._sender._bufferedBytes += length;
        else websocket._bufferedAmount += length;
      }
      if (cb) {
        const err = new Error(
          `WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`
        );
        process.nextTick(cb, err);
      }
    }
    function receiverOnConclude(code, reason) {
      const websocket = this[kWebSocket];
      websocket._closeFrameReceived = true;
      websocket._closeCode = code;
      if (reason.length === 0) {
        websocket._closeMessage = EMPTY_BUFFER;
      } else {
        websocket._closeMessage = Buffer.allocUnsafeSlow(reason.length);
        websocket._closeMessage.set(reason);
      }
      if (websocket._socket[kWebSocket] === void 0) return;
      websocket._socket.removeListener("data", socketOnData);
      process.nextTick(resume, websocket._socket);
      if (code === 1005) websocket.close();
      else websocket.close(code, reason);
    }
    function receiverOnDrain() {
      const websocket = this[kWebSocket];
      if (!websocket.isPaused) websocket._socket.resume();
    }
    function receiverOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket._socket[kWebSocket] !== void 0) {
        websocket._socket.removeListener("data", socketOnData);
        process.nextTick(resume, websocket._socket);
        websocket.close(err[kStatusCode]);
      }
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function receiverOnFinish() {
      this[kWebSocket].emitClose();
    }
    function receiverOnMessage(data, isBinary) {
      this[kWebSocket].emit("message", data, isBinary);
    }
    function receiverOnPing(data) {
      const websocket = this[kWebSocket];
      if (websocket._autoPong && websocket.readyState === WebSocket2.OPEN) {
        if (websocket._maxPendingAutoPongs > 0 && websocket._pendingAutoPongs >= websocket._maxPendingAutoPongs) {
          websocket.terminate();
        } else {
          websocket._pendingAutoPongs++;
          websocket.pong(data, !this._isServer, websocket._autoPongComplete);
        }
      }
      websocket.emit("ping", data);
    }
    function autoPongComplete(websocket) {
      websocket._pendingAutoPongs--;
    }
    function receiverOnPong(data) {
      this[kWebSocket].emit("pong", data);
    }
    function resume(stream) {
      stream.resume();
    }
    function senderOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket.readyState === WebSocket2.CLOSED) return;
      if (websocket.readyState === WebSocket2.OPEN) {
        websocket._readyState = WebSocket2.CLOSING;
        setCloseTimer(websocket);
      }
      this._socket.end();
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function setCloseTimer(websocket) {
      websocket._closeTimer = setTimeout(
        websocket._socket.destroy.bind(websocket._socket),
        websocket._closeTimeout
      );
    }
    function socketOnClose() {
      const websocket = this[kWebSocket];
      this.removeListener("close", socketOnClose);
      this.removeListener("data", socketOnData);
      this.removeListener("end", socketOnEnd);
      websocket._readyState = WebSocket2.CLOSING;
      if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
        const chunk = this.read(this._readableState.length);
        websocket._receiver.write(chunk);
      }
      websocket._receiver.end();
      this[kWebSocket] = void 0;
      clearTimeout(websocket._closeTimer);
      if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) {
        websocket.emitClose();
      } else {
        websocket._receiver.on("error", receiverOnFinish);
        websocket._receiver.on("finish", receiverOnFinish);
      }
    }
    function socketOnData(chunk) {
      if (!this[kWebSocket]._receiver.write(chunk)) {
        this.pause();
      }
    }
    function socketOnEnd() {
      const websocket = this[kWebSocket];
      websocket._readyState = WebSocket2.CLOSING;
      websocket._receiver.end();
      this.end();
    }
    function socketOnError() {
      const websocket = this[kWebSocket];
      this.removeListener("error", socketOnError);
      this.on("error", NOOP);
      if (websocket) {
        websocket._readyState = WebSocket2.CLOSING;
        this.destroy();
      }
    }
  }
});

// node_modules/ws/lib/stream.js
var require_stream = __commonJS({
  "node_modules/ws/lib/stream.js"(exports, module) {
    "use strict";
    var WebSocket2 = require_websocket();
    var { Duplex } = __require("stream");
    function emitClose(stream) {
      stream.emit("close");
    }
    function duplexOnEnd() {
      if (!this.destroyed && this._writableState.finished) {
        this.destroy();
      }
    }
    function duplexOnError(err) {
      this.removeListener("error", duplexOnError);
      this.destroy();
      if (this.listenerCount("error") === 0) {
        this.emit("error", err);
      }
    }
    function createWebSocketStream2(ws, options) {
      let terminateOnDestroy = true;
      const duplex = new Duplex({
        ...options,
        autoDestroy: false,
        emitClose: false,
        objectMode: false,
        writableObjectMode: false
      });
      ws.on("message", function message(msg, isBinary) {
        const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
        if (!duplex.push(data)) ws.pause();
      });
      ws.once("error", function error(err) {
        if (duplex.destroyed) return;
        terminateOnDestroy = false;
        duplex.destroy(err);
      });
      ws.once("close", function close() {
        if (duplex.destroyed) return;
        duplex.push(null);
      });
      duplex._destroy = function(err, callback) {
        if (ws.readyState === ws.CLOSED) {
          callback(err);
          process.nextTick(emitClose, duplex);
          return;
        }
        let called = false;
        ws.once("error", function error(err2) {
          called = true;
          callback(err2);
        });
        ws.once("close", function close() {
          if (!called) callback(err);
          process.nextTick(emitClose, duplex);
        });
        if (terminateOnDestroy) ws.terminate();
      };
      duplex._final = function(callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._final(callback);
          });
          return;
        }
        if (ws._socket === null) return;
        if (ws._socket._writableState.finished) {
          callback();
          if (duplex._readableState.endEmitted) duplex.destroy();
        } else {
          ws._socket.once("finish", function finish() {
            callback();
          });
          ws.close();
        }
      };
      duplex._read = function() {
        if (ws.isPaused) ws.resume();
      };
      duplex._write = function(chunk, encoding, callback) {
        if (ws.readyState === ws.CONNECTING) {
          ws.once("open", function open() {
            duplex._write(chunk, encoding, callback);
          });
          return;
        }
        ws.send(chunk, callback);
      };
      duplex.on("end", duplexOnEnd);
      duplex.on("error", duplexOnError);
      return duplex;
    }
    module.exports = createWebSocketStream2;
  }
});

// node_modules/ws/lib/subprotocol.js
var require_subprotocol = __commonJS({
  "node_modules/ws/lib/subprotocol.js"(exports, module) {
    "use strict";
    var { tokenChars } = require_validation();
    function parse(header) {
      const protocols = /* @__PURE__ */ new Set();
      let start = -1;
      let end = -1;
      let i = 0;
      for (i; i < header.length; i++) {
        const code = header.charCodeAt(i);
        if (end === -1 && tokenChars[code] === 1) {
          if (start === -1) start = i;
        } else if (i !== 0 && (code === 32 || code === 9)) {
          if (end === -1 && start !== -1) end = i;
        } else if (code === 44) {
          if (start === -1) {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
          if (end === -1) end = i;
          const protocol2 = header.slice(start, end);
          if (protocols.has(protocol2)) {
            throw new SyntaxError(`The "${protocol2}" subprotocol is duplicated`);
          }
          protocols.add(protocol2);
          start = end = -1;
        } else {
          throw new SyntaxError(`Unexpected character at index ${i}`);
        }
      }
      if (start === -1 || end !== -1) {
        throw new SyntaxError("Unexpected end of input");
      }
      const protocol = header.slice(start, i);
      if (protocols.has(protocol)) {
        throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
      }
      protocols.add(protocol);
      return protocols;
    }
    module.exports = { parse };
  }
});

// node_modules/ws/lib/websocket-server.js
var require_websocket_server = __commonJS({
  "node_modules/ws/lib/websocket-server.js"(exports, module) {
    "use strict";
    var EventEmitter = __require("events");
    var http2 = __require("http");
    var { Duplex } = __require("stream");
    var { createHash } = __require("crypto");
    var extension2 = require_extension();
    var PerMessageDeflate2 = require_permessage_deflate();
    var subprotocol2 = require_subprotocol();
    var WebSocket2 = require_websocket();
    var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
    var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
    var RUNNING = 0;
    var CLOSING = 1;
    var CLOSED = 2;
    var WebSocketServer2 = class extends EventEmitter {
      /**
       * Create a `WebSocketServer` instance.
       *
       * @param {Object} options Configuration options
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Boolean} [options.autoPong=true] Specifies whether or not to
       *     automatically send a pong in response to a ping
       * @param {Number} [options.backlog=511] The maximum length of the queue of
       *     pending connections
       * @param {Boolean} [options.clientTracking=true] Specifies whether or not to
       *     track clients
       * @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
       *     wait for the closing handshake to finish after `websocket.close()` is
       *     called
       * @param {Function} [options.handleProtocols] A hook to handle protocols
       * @param {String} [options.host] The hostname where to bind the server
       * @param {Number} [options.maxBufferedChunks=262144] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=16384] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=104857600] The maximum allowed message
       *     size
       * @param {Number} [options.maxPendingAutoPongs=60] The maximum number of
       *     pending automatic pongs
       * @param {Boolean} [options.noServer=false] Enable no server mode
       * @param {String} [options.path] Accept only connections matching this path
       * @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
       *     permessage-deflate
       * @param {Number} [options.port] The port where to bind the server
       * @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
       *     server to use
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @param {Function} [options.verifyClient] A hook to reject connections
       * @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
       *     class to use. It must be the `WebSocket` class or class that extends it
       * @param {Function} [callback] A listener for the `listening` event
       */
      constructor(options, callback) {
        super();
        options = {
          allowSynchronousEvents: true,
          autoPong: true,
          maxBufferedChunks: 256 * 1024,
          maxFragments: 16 * 1024,
          maxPayload: 100 * 1024 * 1024,
          maxPendingAutoPongs: 60,
          skipUTF8Validation: false,
          perMessageDeflate: false,
          handleProtocols: null,
          clientTracking: true,
          closeTimeout: CLOSE_TIMEOUT,
          verifyClient: null,
          noServer: false,
          backlog: null,
          // use default (511 as implemented in net.js)
          server: null,
          host: null,
          path: null,
          port: null,
          WebSocket: WebSocket2,
          ...options
        };
        if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) {
          throw new TypeError(
            'One and only one of the "port", "server", or "noServer" options must be specified'
          );
        }
        if (options.port != null) {
          this._server = http2.createServer((req, res) => {
            const body = http2.STATUS_CODES[426];
            res.writeHead(426, {
              "Content-Length": body.length,
              "Content-Type": "text/plain"
            });
            res.end(body);
          });
          this._server.listen(
            options.port,
            options.host,
            options.backlog,
            callback
          );
        } else if (options.server) {
          this._server = options.server;
        }
        if (this._server) {
          const emitConnection = this.emit.bind(this, "connection");
          this._removeListeners = addListeners(this._server, {
            listening: this.emit.bind(this, "listening"),
            error: this.emit.bind(this, "error"),
            upgrade: (req, socket, head) => {
              this.handleUpgrade(req, socket, head, emitConnection);
            }
          });
        }
        if (options.perMessageDeflate === true) options.perMessageDeflate = {};
        if (options.clientTracking) {
          this.clients = /* @__PURE__ */ new Set();
          this._shouldEmitClose = false;
        }
        this.options = options;
        this._state = RUNNING;
      }
      /**
       * Returns the bound address, the address family name, and port of the server
       * as reported by the operating system if listening on an IP socket.
       * If the server is listening on a pipe or UNIX domain socket, the name is
       * returned as a string.
       *
       * @return {(Object|String|null)} The address of the server
       * @public
       */
      address() {
        if (this.options.noServer) {
          throw new Error('The server is operating in "noServer" mode');
        }
        if (!this._server) return null;
        return this._server.address();
      }
      /**
       * Stop the server from accepting new connections and emit the `'close'` event
       * when all existing connections are closed.
       *
       * @param {Function} [cb] A one-time listener for the `'close'` event
       * @public
       */
      close(cb) {
        if (this._state === CLOSED) {
          if (cb) {
            this.once("close", () => {
              cb(new Error("The server is not running"));
            });
          }
          process.nextTick(emitClose, this);
          return;
        }
        if (cb) this.once("close", cb);
        if (this._state === CLOSING) return;
        this._state = CLOSING;
        if (this.options.noServer || this.options.server) {
          if (this._server) {
            this._removeListeners();
            this._removeListeners = this._server = null;
          }
          if (this.clients) {
            if (!this.clients.size) {
              process.nextTick(emitClose, this);
            } else {
              this._shouldEmitClose = true;
            }
          } else {
            process.nextTick(emitClose, this);
          }
        } else {
          const server = this._server;
          this._removeListeners();
          this._removeListeners = this._server = null;
          server.close(() => {
            emitClose(this);
          });
        }
      }
      /**
       * See if a given request should be handled by this server instance.
       *
       * @param {http.IncomingMessage} req Request object to inspect
       * @return {Boolean} `true` if the request is valid, else `false`
       * @public
       */
      shouldHandle(req) {
        if (this.options.path) {
          const index = req.url.indexOf("?");
          const pathname = index !== -1 ? req.url.slice(0, index) : req.url;
          if (pathname !== this.options.path) return false;
        }
        return true;
      }
      /**
       * Handle a HTTP Upgrade request.
       *
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @public
       */
      handleUpgrade(req, socket, head, cb) {
        socket.on("error", socketOnError);
        const key = req.headers["sec-websocket-key"];
        const upgrade = req.headers.upgrade;
        const version = req.headers["sec-websocket-version"];
        if (req.method !== "GET") {
          const message = "Invalid HTTP method";
          abortHandshakeOrEmitwsClientError(this, req, socket, 405, message);
          return;
        }
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          const message = "Invalid Upgrade header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (key === void 0 || !keyRegex.test(key)) {
          const message = "Missing or invalid Sec-WebSocket-Key header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (version !== "13" && version !== "8") {
          const message = "Missing or invalid Sec-WebSocket-Version header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message, {
            "Sec-WebSocket-Version": "13, 8"
          });
          return;
        }
        if (!this.shouldHandle(req)) {
          abortHandshake(socket, 400);
          return;
        }
        const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
        let protocols = /* @__PURE__ */ new Set();
        if (secWebSocketProtocol !== void 0) {
          try {
            protocols = subprotocol2.parse(secWebSocketProtocol);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Protocol header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
        const extensions = {};
        if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
          const perMessageDeflate = new PerMessageDeflate2({
            ...this.options.perMessageDeflate,
            isServer: true,
            maxPayload: this.options.maxPayload
          });
          try {
            const offers = extension2.parse(secWebSocketExtensions);
            if (offers[PerMessageDeflate2.extensionName]) {
              perMessageDeflate.accept(offers[PerMessageDeflate2.extensionName]);
              extensions[PerMessageDeflate2.extensionName] = perMessageDeflate;
            }
          } catch (err) {
            const message = "Invalid or unacceptable Sec-WebSocket-Extensions header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        if (this.options.verifyClient) {
          const info = {
            origin: req.headers[`${version === "8" ? "sec-websocket-origin" : "origin"}`],
            secure: !!(req.socket.authorized || req.socket.encrypted),
            req
          };
          if (this.options.verifyClient.length === 2) {
            this.options.verifyClient(info, (verified, code, message, headers) => {
              if (!verified) {
                return abortHandshake(socket, code || 401, message, headers);
              }
              this.completeUpgrade(
                extensions,
                key,
                protocols,
                req,
                socket,
                head,
                cb
              );
            });
            return;
          }
          if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
        }
        this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
      }
      /**
       * Upgrade the connection to WebSocket.
       *
       * @param {Object} extensions The accepted extensions
       * @param {String} key The value of the `Sec-WebSocket-Key` header
       * @param {Set} protocols The subprotocols
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @throws {Error} If called more than once with the same socket
       * @private
       */
      completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
        if (!socket.readable || !socket.writable) return socket.destroy();
        if (socket[kWebSocket]) {
          throw new Error(
            "server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration"
          );
        }
        if (this._state > RUNNING) return abortHandshake(socket, 503);
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        const headers = [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${digest}`
        ];
        const ws = new this.options.WebSocket(null, void 0, this.options);
        if (protocols.size) {
          const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
          if (protocol) {
            headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
            ws._protocol = protocol;
          }
        }
        if (extensions[PerMessageDeflate2.extensionName]) {
          const params = extensions[PerMessageDeflate2.extensionName].params;
          const value = extension2.format({
            [PerMessageDeflate2.extensionName]: [params]
          });
          headers.push(`Sec-WebSocket-Extensions: ${value}`);
          ws._extensions = extensions;
        }
        this.emit("headers", headers, req);
        socket.write(headers.concat("\r\n").join("\r\n"));
        socket.removeListener("error", socketOnError);
        ws.setSocket(socket, head, {
          allowSynchronousEvents: this.options.allowSynchronousEvents,
          maxBufferedChunks: this.options.maxBufferedChunks,
          maxFragments: this.options.maxFragments,
          maxPayload: this.options.maxPayload,
          skipUTF8Validation: this.options.skipUTF8Validation
        });
        if (this.clients) {
          this.clients.add(ws);
          ws.on("close", () => {
            this.clients.delete(ws);
            if (this._shouldEmitClose && !this.clients.size) {
              process.nextTick(emitClose, this);
            }
          });
        }
        cb(ws, req);
      }
    };
    module.exports = WebSocketServer2;
    function addListeners(server, map) {
      for (const event of Object.keys(map)) server.on(event, map[event]);
      return function removeListeners() {
        for (const event of Object.keys(map)) {
          server.removeListener(event, map[event]);
        }
      };
    }
    function emitClose(server) {
      server._state = CLOSED;
      server.emit("close");
    }
    function socketOnError() {
      this.destroy();
    }
    function abortHandshake(socket, code, message, headers) {
      message = message || http2.STATUS_CODES[code];
      headers = {
        Connection: "close",
        "Content-Type": "text/html",
        "Content-Length": Buffer.byteLength(message),
        ...headers
      };
      socket.once("finish", socket.destroy);
      socket.end(
        `HTTP/1.1 ${code} ${http2.STATUS_CODES[code]}\r
` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message
      );
    }
    function abortHandshakeOrEmitwsClientError(server, req, socket, code, message, headers) {
      if (server.listenerCount("wsClientError")) {
        const err = new Error(message);
        Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
        server.emit("wsClientError", err, socket, req);
      } else {
        abortHandshake(socket, code, message, headers);
      }
    }
  }
});

// src/server/index.ts
import fs4 from "node:fs";
import path4 from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// src/server/zod.ts
var z = globalThis.__wbZod;

// src/server/index.ts
import crypto3 from "node:crypto";

// node_modules/@dagrejs/dagre/dist/dagre.esm.js
var Te = Object.defineProperty;
var Sn = (e, n, t) => n in e ? Te(e, n, { enumerable: true, configurable: true, writable: true, value: t }) : e[n] = t;
var Mn = (e, n) => {
  for (var t in n) Te(e, t, { get: n[t], enumerable: true });
};
var je = (e, n, t) => Sn(e, typeof n != "symbol" ? n + "" : n, t);
var ie = {};
Mn(ie, { Graph: () => T, alg: () => H });
var Pn = Object.defineProperty;
var Se = (e, n) => {
  for (var t in n) Pn(e, t, { get: n[t], enumerable: true });
};
var Q = class {
  constructor(e) {
    this._isDirected = true, this._isMultigraph = false, this._isCompound = false, this._nodes = {}, this._in = {}, this._preds = {}, this._out = {}, this._sucs = {}, this._edgeObjs = {}, this._edgeLabels = {}, this._nodeCount = 0, this._edgeCount = 0, this._defaultNodeLabelFn = () => {
    }, this._defaultEdgeLabelFn = () => {
    }, e && (this._isDirected = "directed" in e ? e.directed : true, this._isMultigraph = "multigraph" in e ? e.multigraph : false, this._isCompound = "compound" in e ? e.compound : false), this._isCompound && (this._parent = {}, this._children = {}, this._children["\0"] = {});
  }
  isDirected() {
    return this._isDirected;
  }
  isMultigraph() {
    return this._isMultigraph;
  }
  isCompound() {
    return this._isCompound;
  }
  setGraph(e) {
    return this._label = e, this;
  }
  graph() {
    return this._label;
  }
  setDefaultNodeLabel(e) {
    return typeof e != "function" ? this._defaultNodeLabelFn = () => e : this._defaultNodeLabelFn = e, this;
  }
  nodeCount() {
    return this._nodeCount;
  }
  nodes() {
    return Object.keys(this._nodes);
  }
  sources() {
    return this.nodes().filter((e) => Object.keys(this._in[e]).length === 0);
  }
  sinks() {
    return this.nodes().filter((e) => Object.keys(this._out[e]).length === 0);
  }
  setNodes(e, n) {
    return e.forEach((t) => {
      n !== void 0 ? this.setNode(t, n) : this.setNode(t);
    }), this;
  }
  setNode(e, n) {
    return e in this._nodes ? (arguments.length > 1 && (this._nodes[e] = n), this) : (this._nodes[e] = arguments.length > 1 ? n : this._defaultNodeLabelFn(e), this._isCompound && (this._parent[e] = "\0", this._children[e] = {}, this._children["\0"][e] = true), this._in[e] = {}, this._preds[e] = {}, this._out[e] = {}, this._sucs[e] = {}, ++this._nodeCount, this);
  }
  node(e) {
    return this._nodes[e];
  }
  hasNode(e) {
    return e in this._nodes;
  }
  removeNode(e) {
    if (e in this._nodes) {
      let n = (t) => this.removeEdge(this._edgeObjs[t]);
      delete this._nodes[e], this._isCompound && (this._removeFromParentsChildList(e), delete this._parent[e], this.children(e).forEach((t) => {
        this.setParent(t);
      }), delete this._children[e]), Object.keys(this._in[e]).forEach(n), delete this._in[e], delete this._preds[e], Object.keys(this._out[e]).forEach(n), delete this._out[e], delete this._sucs[e], --this._nodeCount;
    }
    return this;
  }
  setParent(e, n) {
    if (!this._isCompound) throw new Error("Cannot set parent in a non-compound graph");
    if (n === void 0) n = "\0";
    else {
      n += "";
      for (let t = n; t !== void 0; t = this.parent(t)) if (t === e) throw new Error("Setting " + n + " as parent of " + e + " would create a cycle");
      this.setNode(n);
    }
    return this.setNode(e), this._removeFromParentsChildList(e), this._parent[e] = n, this._children[n][e] = true, this;
  }
  parent(e) {
    if (this._isCompound) {
      let n = this._parent[e];
      if (n !== "\0") return n;
    }
  }
  children(e = "\0") {
    if (this._isCompound) {
      let n = this._children[e];
      if (n) return Object.keys(n);
    } else {
      if (e === "\0") return this.nodes();
      if (this.hasNode(e)) return [];
    }
    return [];
  }
  predecessors(e) {
    let n = this._preds[e];
    if (n) return Object.keys(n);
  }
  successors(e) {
    let n = this._sucs[e];
    if (n) return Object.keys(n);
  }
  neighbors(e) {
    let n = this.predecessors(e);
    if (n) {
      let t = new Set(n), r = this.successors(e);
      if (r) for (let o of r) t.add(o);
      return Array.from(t.values());
    }
  }
  isLeaf(e) {
    var n;
    let t;
    return this.isDirected() ? t = this.successors(e) : t = this.neighbors(e), ((n = t == null ? void 0 : t.length) != null ? n : 0) === 0;
  }
  filterNodes(e) {
    let n = new this.constructor({ directed: this._isDirected, multigraph: this._isMultigraph, compound: this._isCompound });
    n.setGraph(this.graph()), Object.entries(this._nodes).forEach(([o, i]) => {
      e(o) && n.setNode(o, i);
    }), Object.values(this._edgeObjs).forEach((o) => {
      n.hasNode(o.v) && n.hasNode(o.w) && n.setEdge(o, this.edge(o));
    });
    let t = {}, r = (o) => {
      let i = this.parent(o);
      return !i || n.hasNode(i) ? (t[o] = i, i) : i in t ? t[i] : r(i);
    };
    return this._isCompound && n.nodes().forEach((o) => n.setParent(o, r(o))), n;
  }
  setDefaultEdgeLabel(e) {
    return typeof e != "function" ? this._defaultEdgeLabelFn = () => e : this._defaultEdgeLabelFn = e, this;
  }
  edgeCount() {
    return this._edgeCount;
  }
  edges() {
    return Object.values(this._edgeObjs);
  }
  setPath(e, n) {
    return e.reduce((t, r) => (n !== void 0 ? this.setEdge(t, r, n) : this.setEdge(t, r), r)), this;
  }
  setEdge(e, n, t, r) {
    let o, i, s, a, l = false;
    typeof e == "object" && e !== null && "v" in e ? (o = e.v, i = e.w, s = e.name, arguments.length === 2 && (a = n, l = true)) : (o = e, i = n, s = r, arguments.length > 2 && (a = t, l = true)), o = "" + o, i = "" + i, s !== void 0 && (s = "" + s);
    let u = z2(this._isDirected, o, i, s);
    if (u in this._edgeLabels) return l && (this._edgeLabels[u] = a), this;
    if (s !== void 0 && !this._isMultigraph) throw new Error("Cannot set a named edge when isMultigraph = false");
    this.setNode(o), this.setNode(i), this._edgeLabels[u] = l ? a : this._defaultEdgeLabelFn(o, i, s);
    let d = Fn(this._isDirected, o, i, s);
    return o = d.v, i = d.w, Object.freeze(d), this._edgeObjs[u] = d, Re(this._preds[i], o), Re(this._sucs[o], i), this._in[i][u] = d, this._out[o][u] = d, this._edgeCount++, this;
  }
  edge(e, n, t) {
    let r = arguments.length === 1 ? oe(this._isDirected, e) : z2(this._isDirected, e, n, t);
    return this._edgeLabels[r];
  }
  edgeAsObj(e, n, t) {
    let r = arguments.length === 1 ? this.edge(e) : this.edge(e, n, t);
    return typeof r != "object" || r === null ? { label: r } : r;
  }
  hasEdge(e, n, t) {
    return (arguments.length === 1 ? oe(this._isDirected, e) : z2(this._isDirected, e, n, t)) in this._edgeLabels;
  }
  removeEdge(e, n, t) {
    let r = arguments.length === 1 ? oe(this._isDirected, e) : z2(this._isDirected, e, n, t), o = this._edgeObjs[r];
    if (o) {
      let i = o.v, s = o.w;
      delete this._edgeLabels[r], delete this._edgeObjs[r], Ie(this._preds[s], i), Ie(this._sucs[i], s), delete this._in[s][r], delete this._out[i][r], this._edgeCount--;
    }
    return this;
  }
  inEdges(e, n) {
    return this.isDirected() ? this.filterEdges(this._in[e], e, n) : this.nodeEdges(e, n);
  }
  outEdges(e, n) {
    return this.isDirected() ? this.filterEdges(this._out[e], e, n) : this.nodeEdges(e, n);
  }
  nodeEdges(e, n) {
    if (e in this._nodes) return this.filterEdges({ ...this._in[e], ...this._out[e] }, e, n);
  }
  _removeFromParentsChildList(e) {
    delete this._children[this._parent[e]][e];
  }
  filterEdges(e, n, t) {
    if (!e) return;
    let r = Object.values(e);
    return t ? r.filter((o) => o.v === n && o.w === t || o.v === t && o.w === n) : r;
  }
};
function Re(e, n) {
  e[n] ? e[n]++ : e[n] = 1;
}
function Ie(e, n) {
  e[n] !== void 0 && !--e[n] && delete e[n];
}
function z2(e, n, t, r) {
  let o = "" + n, i = "" + t;
  if (!e && o > i) {
    let s = o;
    o = i, i = s;
  }
  return o + "" + i + "" + (r === void 0 ? "\0" : r);
}
function Fn(e, n, t, r) {
  let o = "" + n, i = "" + t;
  if (!e && o > i) {
    let a = o;
    o = i, i = a;
  }
  let s = { v: o, w: i };
  return r && (s.name = r), s;
}
function oe(e, n) {
  return z2(e, n.v, n.w, n.name);
}
var Dn = {};
Se(Dn, { read: () => Bn, write: () => An });
function An(e) {
  let n = { options: { directed: e.isDirected(), multigraph: e.isMultigraph(), compound: e.isCompound() }, nodes: Vn(e), edges: Yn(e) }, t = e.graph();
  return t !== void 0 && (n.value = structuredClone(t)), n;
}
function Vn(e) {
  return e.nodes().map((n) => {
    let t = e.node(n), r = e.parent(n), o = { v: n };
    return t !== void 0 && (o.value = t), r !== void 0 && (o.parent = r), o;
  });
}
function Yn(e) {
  return e.edges().map((n) => {
    let t = e.edge(n), r = { v: n.v, w: n.w };
    return n.name !== void 0 && (r.name = n.name), t !== void 0 && (r.value = t), r;
  });
}
function Bn(e) {
  let n = new Q(e.options);
  return e.value !== void 0 && n.setGraph(e.value), e.nodes.forEach((t) => {
    n.setNode(t.v, t.value), t.parent && n.setParent(t.v, t.parent);
  }), e.edges.forEach((t) => {
    n.setEdge({ v: t.v, w: t.w, name: t.name }, t.value);
  }), n;
}
var H = {};
Se(H, { CycleException: () => K, bellmanFord: () => Me, components: () => zn, dijkstra: () => J, dijkstraAll: () => $n, findCycles: () => Un, floydWarshall: () => Kn, isAcyclic: () => Zn, postorder: () => nt, preorder: () => tt, prim: () => rt, shortestPaths: () => ot, tarjan: () => Fe, topsort: () => De });
var Wn = () => 1;
function Me(e, n, t, r) {
  return Xn(e, String(n), t || Wn, r || function(o) {
    var i;
    return (i = e.outEdges(o)) != null ? i : [];
  });
}
function Xn(e, n, t, r) {
  let o = {}, i, s = 0, a = e.nodes(), l = function(c) {
    let f = o[c.v], h = o[c.w];
    if (!f || !h) return;
    let g = t(c);
    f.distance + g < h.distance && (o[c.w] = { distance: f.distance + g, predecessor: c.v }, i = true);
  }, u = function() {
    a.forEach(function(c) {
      r(c).forEach(function(f) {
        let h = f.v === c ? f.v : f.w, g = h === f.v ? f.w : f.v;
        l({ v: h, w: g });
      });
    });
  };
  a.forEach(function(c) {
    let f = c === n ? 0 : Number.POSITIVE_INFINITY;
    o[c] = { distance: f, predecessor: "" };
  });
  let d = a.length;
  for (let c = 1; c < d && (i = false, s++, u(), !!i); c++) ;
  if (s === d - 1 && (i = false, u(), i)) throw new Error("The graph contains a negative weight cycle");
  return o;
}
function zn(e) {
  let n = {}, t = [], r;
  function o(i) {
    var s, a;
    i in n || (n[i] = true, r.push(i), (s = e.successors(i)) == null || s.forEach(o), (a = e.predecessors(i)) == null || a.forEach(o));
  }
  return e.nodes().forEach(function(i) {
    r = [], o(i), r.length && t.push(r);
  }), t;
}
var Pe = class {
  constructor() {
    this._arr = [], this._keyIndices = {};
  }
  size() {
    return this._arr.length;
  }
  keys() {
    return this._arr.map((e) => e.key);
  }
  has(e) {
    return e in this._keyIndices;
  }
  priority(e) {
    let n = this._keyIndices[e];
    if (n !== void 0) return this._arr[n].priority;
  }
  min() {
    if (this.size() === 0) throw new Error("Queue underflow");
    return this._arr[0].key;
  }
  add(e, n) {
    let t = this._keyIndices, r = String(e);
    if (!(r in t)) {
      let o = this._arr, i = o.length;
      return t[r] = i, o.push({ key: r, priority: n }), this._decrease(i), true;
    }
    return false;
  }
  removeMin() {
    if (this.size() === 0) throw new Error("Queue underflow");
    this._swap(0, this._arr.length - 1);
    let e = this._arr.pop();
    return delete this._keyIndices[e.key], this._heapify(0), e.key;
  }
  decrease(e, n) {
    let t = this._keyIndices[e];
    if (t === void 0) throw new Error(`Key not found: ${e}`);
    let r = this._arr[t].priority;
    if (n > r) throw new Error(`New priority is greater than current priority. Key: ${e} Old: ${r} New: ${n}`);
    this._arr[t].priority = n, this._decrease(t);
  }
  _heapify(e) {
    let n = this._arr, t = 2 * e, r = t + 1, o = e;
    t < n.length && (o = n[t].priority < n[o].priority ? t : o, r < n.length && (o = n[r].priority < n[o].priority ? r : o), o !== e && (this._swap(e, o), this._heapify(o)));
  }
  _decrease(e) {
    let n = this._arr, t = n[e].priority, r;
    for (; e !== 0 && (r = e >> 1, !(n[r].priority < t)); ) this._swap(e, r), e = r;
  }
  _swap(e, n) {
    let t = this._arr, r = this._keyIndices, o = t[e], i = t[n];
    t[e] = i, t[n] = o, r[i.key] = e, r[o.key] = n;
  }
};
var Hn = () => 1;
function J(e, n, t, r) {
  let o = function(i) {
    var s;
    return (s = e.outEdges(i)) != null ? s : [];
  };
  return qn(e, String(n), t || Hn, r || o);
}
function qn(e, n, t, r) {
  let o = {}, i = new Pe(), s, a, l = function(u) {
    let d = u.v !== s ? u.v : u.w, c = o[d];
    if (!c) return;
    let f = t(u), h = a.distance + f;
    if (f < 0) throw new Error("dijkstra does not allow negative edge weights. Bad edge: " + u + " Weight: " + f);
    h < c.distance && (c.distance = h, c.predecessor = s, i.decrease(d, h));
  };
  for (e.nodes().forEach(function(u) {
    let d = u === n ? 0 : Number.POSITIVE_INFINITY;
    o[u] = { distance: d, predecessor: "" }, i.add(u, d);
  }); i.size() > 0; ) {
    s = i.removeMin();
    let u = o[s];
    if (!u || u.distance === Number.POSITIVE_INFINITY) break;
    a = u, r(s).forEach(l);
  }
  return o;
}
function $n(e, n, t) {
  return e.nodes().reduce(function(r, o) {
    return r[o] = J(e, o, n, t), r;
  }, {});
}
function Fe(e) {
  let n = 0, t = [], r = {}, o = [];
  function i(s) {
    var a;
    let l = r[s] = { onStack: true, lowlink: n, index: n++ };
    if (t.push(s), (a = e.successors(s)) == null || a.forEach(function(u) {
      if (u in r) {
        let d = r[u];
        d != null && d.onStack && (l.lowlink = Math.min(l.lowlink, d.index));
      } else {
        i(u);
        let d = r[u];
        d && (l.lowlink = Math.min(l.lowlink, d.lowlink));
      }
    }), l.lowlink === l.index) {
      let u = [], d;
      do {
        d = t.pop();
        let c = r[d];
        c && (c.onStack = false), u.push(d);
      } while (s !== d);
      o.push(u);
    }
  }
  return e.nodes().forEach(function(s) {
    s in r || i(s);
  }), o;
}
function Un(e) {
  return Fe(e).filter(function(n) {
    var t;
    let r = n[0];
    return r ? n.length > 1 || n.length === 1 && ((t = e.outEdges(r, r)) != null ? t : []).length > 0 : false;
  });
}
var Jn = () => 1;
function Kn(e, n, t) {
  return Qn(e, n || Jn, t || function(r) {
    var o;
    return (o = e.outEdges(r)) != null ? o : [];
  });
}
function Qn(e, n, t) {
  let r = {}, o = e.nodes();
  return o.forEach(function(i) {
    let s = {};
    r[i] = s, s[i] = { distance: 0, predecessor: "" }, o.forEach(function(a) {
      i !== a && (s[a] = { distance: Number.POSITIVE_INFINITY, predecessor: "" });
    }), t(i).forEach(function(a) {
      let l = a.v === i ? a.w : a.v, u = n(a);
      s[l] = { distance: u, predecessor: i };
    });
  }), o.forEach(function(i) {
    let s = r[i];
    s && o.forEach(function(a) {
      let l = r[a];
      l && o.forEach(function(u) {
        let d = l[i], c = s[u], f = l[u];
        if (d && c && f) {
          let h = d.distance + c.distance;
          h < f.distance && (f.distance = h, f.predecessor = c.predecessor);
        }
      });
    });
  }), r;
}
var K = class extends Error {
  constructor(e) {
    super(e), this.name = "CycleException";
  }
};
function De(e) {
  let n = {}, t = {}, r = [];
  function o(i) {
    var s;
    if (i in t) throw new K();
    i in n || (t[i] = true, n[i] = true, (s = e.predecessors(i)) == null || s.forEach(o), delete t[i], r.push(i));
  }
  if (e.sinks().forEach(o), Object.keys(n).length !== e.nodeCount()) throw new K();
  return r;
}
function Zn(e) {
  try {
    De(e);
  } catch (n) {
    if (n instanceof K) return false;
    throw n;
  }
  return true;
}
function et(e, n, t, r, o) {
  Array.isArray(n) || (n = [n]);
  let i = ((a) => {
    var l;
    return (l = e.isDirected() ? e.successors(a) : e.neighbors(a)) != null ? l : [];
  }), s = {};
  return n.forEach(function(a) {
    if (!e.hasNode(a)) throw new Error("Graph does not have node: " + a);
    o = Ae(e, a, t === "post", s, i, r, o);
  }), o;
}
function Ae(e, n, t, r, o, i, s) {
  return n in r || (r[n] = true, t || (s = i(s, n)), o(n).forEach(function(a) {
    s = Ae(e, a, t, r, o, i, s);
  }), t && (s = i(s, n))), s;
}
function Ve(e, n, t) {
  return et(e, n, t, function(r, o) {
    return r.push(o), r;
  }, []);
}
function nt(e, n) {
  return Ve(e, n, "post");
}
function tt(e, n) {
  return Ve(e, n, "pre");
}
function rt(e, n) {
  var t;
  let r = new Q(), o = {}, i = new Pe(), s;
  function a(d) {
    let c = d.v === s ? d.w : d.v, f = i.priority(c);
    if (f !== void 0) {
      let h = n(d);
      h < f && (o[c] = s, i.decrease(c, h));
    }
  }
  if (e.nodeCount() === 0) return r;
  e.nodes().forEach(function(d) {
    i.add(d, Number.POSITIVE_INFINITY), r.setNode(d);
  });
  let l = e.nodes()[0];
  l !== void 0 && i.decrease(l, 0);
  let u = false;
  for (; i.size() > 0; ) {
    if (s = i.removeMin(), s in o) r.setEdge(s, o[s]);
    else {
      if (u) throw new Error("Input graph is not connected: " + e);
      u = true;
    }
    (t = e.nodeEdges(s)) == null || t.forEach(a);
  }
  return r;
}
function ot(e, n, t, r) {
  return it(e, n, t, r != null ? r : ((o) => {
    var i;
    return (i = e.outEdges(o)) != null ? i : [];
  }));
}
function it(e, n, t, r) {
  if (t === void 0) return J(e, n, t, r);
  let o = false, i = e.nodes();
  for (let s = 0; s < i.length; s++) {
    let a = i[s];
    if (a === void 0) continue;
    let l = r(a);
    for (let u = 0; u < l.length; u++) {
      let d = l[u];
      if (!d) continue;
      let c = d.v === a ? d.v : d.w, f = c === d.v ? d.w : d.v;
      t({ v: c, w: f }) < 0 && (o = true);
    }
    if (o) return Me(e, n, t, r);
  }
  return J(e, n, t, r);
}
var T = Q;
function M(e, n, t, r) {
  let o = r;
  for (; e.hasNode(o); ) o = $(r);
  return t.dummy = n, e.setNode(o, t), o;
}
function Ye(e) {
  let n = new T().setGraph(e.graph());
  return e.nodes().forEach((t) => n.setNode(t, e.node(t))), e.edges().forEach((t) => {
    let r = n.edge(t.v, t.w) || { weight: 0, minlen: 1 }, o = e.edge(t);
    n.setEdge(t.v, t.w, { weight: r.weight + o.weight, minlen: Math.max(r.minlen, o.minlen) });
  }), n;
}
function Z(e) {
  let n = new T({ multigraph: e.isMultigraph() }).setGraph(e.graph());
  return e.nodes().forEach((t) => {
    e.children(t).length || n.setNode(t, e.node(t));
  }), e.edges().forEach((t) => {
    n.setEdge(t, e.edge(t));
  }), n;
}
function se(e, n) {
  let t = e.x, r = e.y, o = n.x - t, i = n.y - r, s = e.width / 2, a = e.height / 2;
  if (!o && !i) throw new Error("Not possible to find intersection inside of the rectangle");
  let l, u;
  return o === 0 || Math.abs(i) * s > Math.abs(o) * a ? (i < 0 && (a = -a), l = a * o / i, u = a) : (o < 0 && (s = -s), l = s, u = s * i / o), { x: t + l, y: r + u };
}
function P(e) {
  let n = D(de(e) + 1).map(() => []);
  return e.nodes().forEach((t) => {
    let r = e.node(t), o = r.rank;
    o !== void 0 && (n[o] || (n[o] = []), n[o][r.order] = t);
  }), n;
}
function Be(e) {
  let n = e.nodes().map((r) => {
    let o = e.node(r).rank;
    return o === void 0 ? Number.MAX_VALUE : o;
  }), t = S(Math.min, n);
  e.nodes().forEach((r) => {
    let o = e.node(r);
    Object.hasOwn(o, "rank") && (o.rank -= t);
  });
}
function We(e) {
  let n = e.nodes().map((s) => e.node(s).rank).filter((s) => s !== void 0), t = S(Math.min, n), r = [];
  e.nodes().forEach((s) => {
    let a = e.node(s).rank - t;
    r[a] || (r[a] = []), r[a].push(s);
  });
  let o = 0, i = e.graph().nodeRankFactor;
  Array.from(r).forEach((s, a) => {
    s === void 0 && a % i !== 0 ? --o : s !== void 0 && o && s.forEach((l) => e.node(l).rank += o);
  });
}
function ae(e, n, t, r) {
  let o = { width: 0, height: 0 };
  return arguments.length >= 4 && (o.rank = t, o.order = r), M(e, "border", o, n);
}
function st(e, n = Xe) {
  let t = [];
  for (let r = 0; r < e.length; r += n) {
    let o = e.slice(r, r + n);
    t.push(o);
  }
  return t;
}
var Xe = 65535;
function S(e, n) {
  if (n.length > Xe) {
    let t = st(n);
    return e(...t.map((r) => e(...r)));
  } else return e(...n);
}
function de(e) {
  let t = e.nodes().map((r) => {
    let o = e.node(r).rank;
    return o === void 0 ? Number.MIN_VALUE : o;
  });
  return S(Math.max, t);
}
function ze(e, n) {
  let t = { lhs: [], rhs: [] };
  return e.forEach((r) => {
    n(r) ? t.lhs.push(r) : t.rhs.push(r);
  }), t;
}
function le(e, n) {
  let t = Date.now();
  try {
    return n();
  } finally {
    console.log(e + " time: " + (Date.now() - t) + "ms");
  }
}
function q(e, n) {
  return n();
}
var at = 0;
function $(e) {
  let n = ++at;
  return e + ("" + n);
}
function D(e, n, t = 1) {
  n == null && (n = e, e = 0);
  let r = (i) => i < n;
  t < 0 && (r = (i) => n < i);
  let o = [];
  for (let i = e; r(i); i += t) o.push(i);
  return o;
}
function W(e, n) {
  let t = {};
  for (let r of n) e[r] !== void 0 && (t[r] = e[r]);
  return t;
}
function X(e, n) {
  let t;
  return typeof n == "string" ? t = (r) => r[n] : t = n, Object.entries(e).reduce((r, [o, i]) => (r[o] = t(i, o), r), {});
}
function He(e, n) {
  return e.reduce((t, r, o) => (t[r] = n[o], t), {});
}
var V = "\0";
function ee(e, n, t) {
  var u, d, c, f, h, g;
  if (!(e && n && t && n.dummy === "edge" && t.dummy === "edge" && n.edgeObj && t.edgeObj && e[n.edgeObj.v] && e[t.edgeObj.v] && e[n.edgeObj.w] && e[t.edgeObj.w])) return 0;
  let r = true;
  n.edgeObj.w === t.edgeObj.w && (r = false);
  let o = r ? (d = (u = e[n.edgeObj.v]) == null ? void 0 : u.rank) != null ? d : NaN + 1 : (f = (c = e[n.edgeObj.w]) == null ? void 0 : c.rank) != null ? f : NaN - 1, i = Object.entries(e).find((m) => {
    var L, y;
    return ((L = m[1].edgeObj) == null ? void 0 : L.v) === n.edgeObj.v && ((y = m[1].edgeObj) == null ? void 0 : y.w) === n.edgeObj.w && m[1].rank === o;
  }), s = Object.entries(e).find((m) => {
    var L, y;
    return ((L = m[1].edgeObj) == null ? void 0 : L.v) === t.edgeObj.v && ((y = m[1].edgeObj) == null ? void 0 : y.w) === t.edgeObj.w && m[1].rank === o;
  });
  if (!i || !s) return 0;
  let a = (h = i[1].order) != null ? h : NaN, l = (g = s[1].order) != null ? g : NaN;
  return isNaN(a - l) ? 0 : a - l;
}
var ue = "3.1.4";
var ce = class {
  constructor() {
    je(this, "_sentinel");
    let n = {};
    n._next = n._prev = n, this._sentinel = n;
  }
  dequeue() {
    let n = this._sentinel, t = n._prev;
    if (t !== n) return qe(t), t;
  }
  enqueue(n) {
    let t = this._sentinel;
    n._prev && n._next && qe(n), n._next = t._next, t._next._prev = n, t._next = n, n._prev = t;
  }
  toString() {
    let n = [], t = this._sentinel, r = t._prev;
    for (; r !== t; ) n.push(JSON.stringify(r, dt)), r = r._prev;
    return "[" + n.join(", ") + "]";
  }
};
function qe(e) {
  e._prev._next = e._next, e._next._prev = e._prev, delete e._next, delete e._prev;
}
function dt(e, n) {
  if (e !== "_next" && e !== "_prev") return n;
}
var $e = ce;
var lt = () => 1;
function be(e, n) {
  if (e.nodeCount() <= 1) return [];
  let t = ct(e, n || lt);
  return ut(t.graph, t.buckets, t.zeroIdx).flatMap((o) => e.outEdges(o.v, o.w) || []);
}
function ut(e, n, t) {
  var a;
  let r = [], o = n[n.length - 1], i = n[0], s;
  for (; e.nodeCount(); ) {
    for (; s = i.dequeue(); ) fe(e, n, t, s);
    for (; s = o.dequeue(); ) fe(e, n, t, s);
    if (e.nodeCount()) {
      for (let l = n.length - 2; l > 0; --l) if (s = (a = n[l]) == null ? void 0 : a.dequeue(), s) {
        r = r.concat(fe(e, n, t, s, true) || []);
        break;
      }
    }
  }
  return r;
}
function fe(e, n, t, r, o) {
  let i = [], s = o ? i : void 0;
  return (e.inEdges(r.v) || []).forEach((a) => {
    let l = e.edge(a), u = e.node(a.v);
    o && i.push({ v: a.v, w: a.w }), u.out -= l, he(n, t, u);
  }), (e.outEdges(r.v) || []).forEach((a) => {
    let l = e.edge(a), u = a.w, d = e.node(u);
    d.in -= l, he(n, t, d);
  }), e.removeNode(r.v), s;
}
function ct(e, n) {
  let t = new T(), r = 0, o = 0;
  e.nodes().forEach((a) => {
    t.setNode(a, { v: a, in: 0, out: 0 });
  }), e.edges().forEach((a) => {
    let l = t.edge(a.v, a.w) || 0, u = n(a), d = l + u;
    t.setEdge(a.v, a.w, d);
    let c = t.node(a.v), f = t.node(a.w);
    o = Math.max(o, c.out += u), r = Math.max(r, f.in += u);
  });
  let i = ft(o + r + 3).map(() => new $e()), s = r + 1;
  return t.nodes().forEach((a) => {
    he(i, s, t.node(a));
  }), { graph: t, buckets: i, zeroIdx: s };
}
function he(e, n, t) {
  var r, o, i;
  t.out ? t.in ? (i = e[t.out - t.in + n]) == null || i.enqueue(t) : (o = e[e.length - 1]) == null || o.enqueue(t) : (r = e[0]) == null || r.enqueue(t);
}
function ft(e) {
  let n = [];
  for (let t = 0; t < e; t++) n.push(t);
  return n;
}
function Ue(e, n) {
  (e.graph().acyclicer === "greedy" ? be(e, r(e)) : ht(e, n != null ? n : null)).forEach((o) => {
    let i = e.edge(o);
    e.removeEdge(o), i.forwardName = o.name, i.reversed = true, e.setEdge(o.w, o.v, i, $("rev"));
  });
  function r(o) {
    return (i) => o.edge(i).weight;
  }
}
function ht(e, n) {
  let t = [], r = {}, o = {};
  function i(l) {
    Object.hasOwn(o, l) || (o[l] = true, r[l] = true, e.outEdges(l).forEach((u) => {
      Object.hasOwn(r, u.w) ? t.push(u) : i(u.w);
    }), delete r[l]);
  }
  function s(l) {
    var u;
    Object.hasOwn(o, l) || (o[l] = true, r[l] = true, (u = e.outEdges(l)) == null || u.forEach((d) => {
      var c, f;
      Object.hasOwn(r, d.w) || ((c = n.node(l)) == null ? void 0 : c.rank) > ((f = n.node(d.w)) == null ? void 0 : f.rank) && bt(e, d.w, d) ? t.push(d) : s(d.w);
    }), delete r[l]);
  }
  let a = i;
  return n && typeof n.node == "function" && (a = s), e.sources().forEach(a), e.nodes().forEach(a), t;
}
function Je(e) {
  e.edges().forEach((n) => {
    let t = e.edge(n);
    if (t.reversed) {
      e.removeEdge(n);
      let r = t.forwardName;
      delete t.reversed, delete t.forwardName, e.setEdge(n.w, n.v, t, r);
    }
  });
}
function bt(e, n, t) {
  let r = /* @__PURE__ */ new Set();
  function o(i) {
    var s;
    if (e.sources().includes(i)) return true;
    r.add(i);
    for (let a of (s = e.inEdges(i)) != null ? s : []) if (!(a.v === t.v && a.w === t.w) && !r.has(a.v) && o(a.v)) return true;
    return false;
  }
  return o(n);
}
function Ke(e) {
  e.graph().dummyChains = [], e.edges().forEach((n) => pt(e, n));
}
function pt(e, n) {
  let t = n.v, r = e.node(t).rank, o = n.w, i = e.node(o).rank, s = n.name, a = e.edge(n), l = a.labelRank;
  if (i === r + 1) return;
  e.removeEdge(n);
  let u, d, c;
  for (c = 0, ++r; r < i; ++c, ++r) a.points = [], d = { width: 0, height: 0, edgeLabel: a, edgeObj: n, rank: r }, u = M(e, "edge", d, "_d"), r === l && (d.width = a.width, d.height = a.height, d.dummy = "edge-label", d.labelpos = a.labelpos), e.setEdge(t, u, { weight: a.weight }, s), c === 0 && e.graph().dummyChains.push(u), t = u;
  e.setEdge(t, o, { weight: a.weight }, s);
}
function Qe(e) {
  e.graph().dummyChains.forEach((n) => {
    let t = e.node(n), r = t.edgeLabel, o;
    for (e.setEdge(t.edgeObj, r); t.dummy; ) o = e.successors(n)[0], e.removeNode(n), r.points.push({ x: t.x, y: t.y }), t.dummy === "edge-label" && (r.x = t.x, r.y = t.y, r.width = t.width, r.height = t.height), n = o, t = e.node(n);
  });
}
function U(e) {
  let n = {};
  function t(r) {
    let o = e.node(r);
    if (Object.hasOwn(n, r)) return o.rank;
    n[r] = true;
    let i = e.outEdges(r), s = i ? i.map((l) => l == null ? Number.POSITIVE_INFINITY : t(l.w) - e.edge(l).minlen) : [], a = S(Math.min, s);
    return a === Number.POSITIVE_INFINITY && (a = 0), o.rank = a;
  }
  e.sources().forEach(t);
}
function A(e, n) {
  return e.node(n.w).rank - e.node(n.v).rank - e.edge(n).minlen;
}
var ne = Et;
function Et(e) {
  let n = new T({ directed: false }), t = e.nodes();
  if (t.length === 0) throw new Error("Graph must have at least one node");
  let r = t[0], o = e.nodeCount();
  n.setNode(r, {});
  let i, s;
  for (; Lt(n, e) < o && (i = yt(n, e), !!i); ) s = n.hasNode(i.v) ? A(e, i) : -A(e, i), wt(n, e, s);
  return n;
}
function Lt(e, n) {
  function t(r) {
    let o = n.nodeEdges(r);
    o && o.forEach((i) => {
      let s = i.v, a = r === s ? i.w : s;
      !e.hasNode(a) && !A(n, i) && (e.setNode(a, {}), e.setEdge(r, a, {}), t(a));
    });
  }
  return e.nodes().forEach(t), e.nodeCount();
}
function yt(e, n) {
  return n.edges().reduce((r, o) => {
    let i = Number.POSITIVE_INFINITY;
    return e.hasNode(o.v) !== e.hasNode(o.w) && (i = A(n, o)), i < r[0] ? [i, o] : r;
  }, [Number.POSITIVE_INFINITY, null])[1];
}
function wt(e, n, t) {
  e.nodes().forEach((r) => n.node(r).rank += t);
}
var { preorder: Nt, postorder: Gt } = H;
var en = Y;
Y.initLowLimValues = pe;
Y.initCutValues = ge;
Y.calcCutValue = nn;
Y.leaveEdge = rn;
Y.enterEdge = on;
Y.exchangeEdges = sn;
function Y(e) {
  e = Ye(e), U(e);
  let n = ne(e);
  pe(n), ge(n, e);
  let t, r;
  for (; t = rn(n); ) r = on(n, e, t), sn(n, e, t, r);
}
function ge(e, n) {
  let t = Gt(e, e.nodes());
  t = t.slice(0, t.length - 1), t.forEach((r) => vt(e, n, r));
}
function vt(e, n, t) {
  let o = e.node(t).parent, i = e.edge(t, o);
  i.cutvalue = nn(e, n, t);
}
function nn(e, n, t) {
  let o = e.node(t).parent, i = true, s = n.edge(t, o), a;
  s || (i = false, s = n.edge(o, t)), a = s.weight;
  let l = n.inEdges(t) || [], u = n.outEdges(t) || [], d = l.length, c = d + u.length;
  for (let f = 0; f < c; f++) {
    let h = f < d ? l[f] : u[f - d], g = h.v === t;
    if (f >= d && h.w === t) continue;
    let m = g ? h.w : h.v;
    if (m !== o) {
      let L = g === i, y = n.edge(h).weight;
      a += L ? y : -y;
      let b = e.edge(t, m);
      if (b) {
        let p = b.cutvalue;
        a += L ? -p : p;
      }
    }
  }
  return a;
}
function pe(e, n) {
  arguments.length < 2 && (n = e.nodes()[0]), tn(e, {}, 1, n);
}
function tn(e, n, t, r, o) {
  let i = t, s = e.node(r);
  n[r] = true;
  let a = e.neighbors(r);
  return a && a.forEach((l) => {
    Object.hasOwn(n, l) || (t = tn(e, n, t, l, r));
  }), s.low = i, s.lim = t++, o ? s.parent = o : delete s.parent, t;
}
function rn(e) {
  return e.edges().find((n) => e.edge(n).cutvalue < 0);
}
function on(e, n, t) {
  let r = t.v, o = t.w;
  n.hasEdge(r, o) || (r = t.w, o = t.v);
  let i = e.node(r), s = e.node(o), a = i, l = false;
  return i.lim > s.lim && (a = s, l = true), n.edges().filter((d) => l === Ze(e, e.node(d.v), a) && l !== Ze(e, e.node(d.w), a)).reduce((d, c) => A(n, c) < A(n, d) ? c : d);
}
function sn(e, n, t, r) {
  let o = t.v, i = t.w;
  e.removeEdge(o, i), e.setEdge(r.v, r.w, {}), pe(e), ge(e, n), kt(e, n);
}
function kt(e, n) {
  let t = e.nodes().find((o) => !e.node(o).parent);
  if (!t) return;
  let r = Nt(e, [t]);
  r = r.slice(1), r.forEach((o) => {
    let s = e.node(o).parent, a = n.edge(o, s), l = false;
    a || (a = n.edge(s, o), l = true), n.node(o).rank = n.node(s).rank + (l ? a.minlen : -a.minlen);
  });
}
function Ze(e, n, t) {
  return t.low <= n.lim && n.lim <= t.lim;
}
var dn = xt;
function xt(e) {
  let n = e.graph().ranker;
  if (typeof n == "function") return n(e);
  switch (n) {
    case "network-simplex":
      an(e);
      break;
    case "tight-tree":
      Ot(e);
      break;
    case "longest-path":
      _t(e);
      break;
    case "none":
      break;
    default:
      an(e);
  }
}
var _t = U;
function Ot(e) {
  U(e), ne(e);
}
function an(e) {
  en(e);
}
var ln = Ct;
function Ct(e) {
  let n = jt(e), t = e.graph();
  if (!Array.isArray(t.dummyChains)) return;
  t.dummyChains.forEach((o) => {
    let i = e.node(o), s = i.edgeObj, a = Tt(e, n, s.v, s.w), l = a.path, u = a.lca, d = 0, c = l[d], f = true;
    for (; o !== s.w; ) {
      if (i = e.node(o), f) {
        for (; (c = l[d]) !== u && e.node(c).maxRank < i.rank; ) d++;
        c === u && (f = false);
      }
      if (!f) {
        for (; d < l.length - 1 && e.node(l[d + 1]).minRank <= i.rank; ) d++;
        c = l[d];
      }
      c !== void 0 && e.setParent(o, c), o = e.successors(o)[0];
    }
  });
}
function Tt(e, n, t, r) {
  let o = [], i = [], s = Math.min(n[t].low, n[r].low), a = Math.max(n[t].lim, n[r].lim), l;
  l = t;
  do
    l = e.parent(l), o.push(l);
  while (l && (n[l].low > s || a > n[l].lim));
  let u = l, d = r;
  for (; (d = e.parent(d)) !== u; ) i.push(d);
  return { path: o.concat(i.reverse()), lca: u };
}
function jt(e) {
  let n = {}, t = 0;
  function r(o) {
    let i = t;
    e.children(o).forEach(r), n[o] = { low: i, lim: t++ };
  }
  return e.children(V).forEach(r), n;
}
function un(e) {
  let n = M(e, "root", {}, "_root"), t = Rt(e), r = Object.values(t), o = S(Math.max, r) - 1, i = 2 * o + 1;
  e.graph().nestingRoot = n, e.edges().forEach((a) => e.edge(a).minlen *= i);
  let s = It(e) + 1;
  e.children(V).forEach((a) => {
    cn(e, n, i, s, o, t, a);
  }), e.graph().nodeRankFactor = i;
}
function cn(e, n, t, r, o, i, s) {
  var c;
  let a = e.children(s);
  if (!a.length) {
    s !== n && e.setEdge(n, s, { weight: 0, minlen: t });
    return;
  }
  let l = ae(e, "_bt"), u = ae(e, "_bb"), d = e.node(s);
  e.setParent(l, s), d.borderTop = l, e.setParent(u, s), d.borderBottom = u, a.forEach((f) => {
    var b;
    cn(e, n, t, r, o, i, f);
    let h = e.node(f), g = h.borderTop ? h.borderTop : f, m = h.borderBottom ? h.borderBottom : f, L = h.borderTop ? r : 2 * r, y = g !== m ? 1 : o - ((b = i[s]) != null ? b : 0) + 1;
    e.setEdge(l, g, { weight: L, minlen: y, nestingEdge: true }), e.setEdge(m, u, { weight: L, minlen: y, nestingEdge: true });
  }), e.parent(s) || e.setEdge(n, l, { weight: 0, minlen: o + ((c = i[s]) != null ? c : 0) });
}
function Rt(e) {
  let n = {};
  function t(r, o) {
    let i = e.children(r);
    i && i.length && i.forEach((s) => t(s, o + 1)), n[r] = o;
  }
  return e.children(V).forEach((r) => t(r, 1)), n;
}
function It(e) {
  return e.edges().reduce((n, t) => n + e.edge(t).weight, 0);
}
function fn(e) {
  let n = e.graph();
  e.removeNode(n.nestingRoot), delete n.nestingRoot, e.edges().forEach((t) => {
    e.edge(t).nestingEdge && e.removeEdge(t);
  });
}
var bn = Mt;
function Mt(e) {
  function n(t) {
    let r = e.children(t), o = e.node(t);
    if (r.length && r.forEach(n), o && Object.hasOwn(o, "minRank")) {
      o.borderLeft = [], o.borderRight = [];
      for (let i = o.minRank, s = o.maxRank + 1; i < s; ++i) hn(e, "borderLeft", "_bl", t, o, i), hn(e, "borderRight", "_br", t, o, i);
    }
  }
  e.children(V).forEach(n);
}
function hn(e, n, t, r, o, i) {
  let s = { width: 0, height: 0, rank: i, borderType: n }, a = o[n][i - 1], l = M(e, "border", s, t);
  o[n][i] = l, e.setParent(l, r), a && e.setEdge(a, l, { weight: 1 });
}
function pn(e) {
  var t;
  let n = (t = e.graph().rankdir) == null ? void 0 : t.toLowerCase();
  (n === "lr" || n === "rl") && En(e);
}
function mn(e) {
  var t;
  let n = (t = e.graph().rankdir) == null ? void 0 : t.toLowerCase();
  (n === "bt" || n === "rl") && Pt(e), (n === "lr" || n === "rl") && (Ft(e), En(e));
}
function En(e) {
  e.nodes().forEach((n) => gn(e.node(n))), e.edges().forEach((n) => gn(e.edge(n)));
}
function gn(e) {
  let n = e.width;
  e.width = e.height, e.height = n;
}
function Pt(e) {
  e.nodes().forEach((n) => me(e.node(n))), e.edges().forEach((n) => {
    var r;
    let t = e.edge(n);
    (r = t.points) == null || r.forEach(me), Object.hasOwn(t, "y") && me(t);
  });
}
function me(e) {
  e.y = -e.y;
}
function Ft(e) {
  e.nodes().forEach((n) => Ee(e.node(n))), e.edges().forEach((n) => {
    var r;
    let t = e.edge(n);
    (r = t.points) == null || r.forEach(Ee), Object.hasOwn(t, "x") && Ee(t);
  });
}
function Ee(e) {
  let n = e.x;
  e.x = e.y, e.y = n;
}
function Le(e, n = null) {
  let t = {}, r = e.nodes().filter((d) => !e.children(d).length), o = r.map((d) => e.node(d).rank), i = S(Math.max, o), s = D(i + 1).map(() => []);
  function a(d) {
    if (t[d]) return;
    t[d] = true;
    let c = e.node(d);
    s[c.rank].push(d);
    let f = e.successors(d);
    f && [...f].sort((g, m) => u(g, m)).forEach(a);
  }
  r.sort((d, c) => e.node(d).rank - e.node(c).rank).forEach(a);
  function u(d, c) {
    let f = e.node(d), h = e.node(c);
    return ee(n, f, h);
  }
  return s;
}
function ye(e, n) {
  let t = 0;
  for (let r = 1; r < n.length; ++r) t += At(e, n[r - 1], n[r]);
  return t;
}
function At(e, n, t) {
  let r = He(t, t.map((u, d) => d)), o = n.flatMap((u) => {
    let d = e.outEdges(u);
    return d ? d.map((c) => ({ pos: r[c.w], weight: e.edge(c).weight })).sort((c, f) => c.pos - f.pos) : [];
  }), i = 1;
  for (; i < t.length; ) i <<= 1;
  let s = 2 * i - 1;
  i -= 1;
  let a = new Array(s).fill(0), l = 0;
  return o.forEach((u) => {
    let d = u.pos + i;
    a[d] += u.weight;
    let c = 0;
    for (; d > 0; ) d % 2 && (c += a[d + 1]), d = d - 1 >> 1, a[d] += u.weight;
    l += u.weight * c;
  }), l;
}
function we(e, n = []) {
  return n.map((t) => {
    let r = e.inEdges(t);
    if (!r || !r.length) return { v: t };
    {
      let o = r.reduce((i, s) => {
        let a = e.edge(s), l = e.node(s.v);
        return { sum: i.sum + a.weight * l.order, weight: i.weight + a.weight };
      }, { sum: 0, weight: 0 });
      return { v: t, barycenter: o.sum / o.weight, weight: o.weight };
    }
  });
}
function Ne(e, n) {
  let t = {};
  e.forEach((o, i) => {
    let s = { indegree: 0, in: [], out: [], vs: [o.v], i };
    o.barycenter !== void 0 && (s.barycenter = o.barycenter, s.weight = o.weight), t[o.v] = s;
  }), n.edges().forEach((o) => {
    let i = t[o.v], s = t[o.w];
    i !== void 0 && s !== void 0 && (s.indegree++, i.out.push(s));
  });
  let r = Object.values(t).filter((o) => !o.indegree);
  return Vt(r);
}
function Vt(e) {
  let n = [];
  function t(o) {
    return (i) => {
      i.merged || (i.barycenter === void 0 || o.barycenter === void 0 || i.barycenter >= o.barycenter) && Yt(o, i);
    };
  }
  function r(o) {
    return (i) => {
      i.in.push(o), --i.indegree === 0 && e.push(i);
    };
  }
  for (; e.length; ) {
    let o = e.pop();
    n.push(o), o.in.reverse().forEach(t(o)), o.out.forEach(r(o));
  }
  return n.filter((o) => !o.merged).map((o) => W(o, ["vs", "i", "barycenter", "weight"]));
}
function Yt(e, n) {
  let t = 0, r = 0;
  e.weight && (t += e.barycenter * e.weight, r += e.weight), n.weight && (t += n.barycenter * n.weight, r += n.weight), e.vs = n.vs.concat(e.vs), e.barycenter = t / r, e.weight = r, e.i = Math.min(n.i, e.i), n.merged = true;
}
function Ge(e, n, t, r, o) {
  let i = {}, s = null, a = null, l = o;
  typeof n == "boolean" ? (l = n, i = {}) : n && (i = n, s = t != null ? t : null, a = r != null ? r : null);
  let u = ze(e, (y) => Object.hasOwn(y, "barycenter")), d = u.lhs, c = u.rhs.sort((y, b) => b.i - y.i), f = [], h = 0, g = 0, m = 0;
  d.sort(Bt(a, s, !!l));
  for (let [y, b] of Object.entries(i)) {
    let p = d.findIndex((E) => E.vs[0] === y);
    d.splice(p + 1, 0, b);
  }
  m = Ln(f, c, m), d.forEach((y) => {
    m += y.vs.length, f.push(y.vs), h += y.barycenter * y.weight, g += y.weight, m = Ln(f, c, m);
  });
  let L = { vs: f.flat(1) };
  return g && (L.barycenter = h / g, L.weight = g), L;
}
function Ln(e, n, t) {
  let r;
  for (; n.length && (r = n[n.length - 1]).i <= t; ) n.pop(), e.push(r.vs), t++;
  return t;
}
function Bt(e, n, t) {
  return (r, o) => {
    if (r.barycenter < o.barycenter) return -1;
    if (r.barycenter > o.barycenter) return 1;
    if (e && (typeof r.vs[0] == "string" || typeof o.vs[0] == "string")) {
      let i = e.node(r.vs[0]), s = e.node(o.vs[0]), a = ee(n, i, s);
      if (a !== 0) return a;
    }
    return t ? o.i - r.i : r.i - o.i;
  };
}
function te(e, n, t, r, o) {
  var y, b, p, E, w, k, _, O, j, R, I;
  let i = null, s = o;
  typeof r == "boolean" ? (s = r, i = null) : r !== void 0 && (i = r);
  let a = e.children(n), l = e.node(n), u = l ? l.borderLeft : void 0, d = l ? l.borderRight : void 0, c = {};
  u && (a = a.filter((v) => v !== u && v !== d));
  let f = we(e, a);
  f.forEach((v) => {
    if (e.children(v.v).length) {
      let { result: x } = te(e, v.v, t, i, s);
      c[v.v] = x, Object.hasOwn(x, "barycenter") && Xt(v, x);
    }
  });
  let h = Ne(f, t);
  Wt(h, c);
  let g = {}, m = false;
  for (let v = 0; v < h.length; v++) for (let x = v + 1; x < h.length; x++) if (!(!h[v] || !h[x] || !((y = h[v]) != null && y.barycenter) || !((b = h[x]) != null && b.barycenter)) && ((p = h[v]) == null ? void 0 : p.barycenter) === h[x].barycenter) {
    let G = (w = (E = h[v]) == null ? void 0 : E.vs[0]) != null ? w : "", N = (_ = (k = h[x]) == null ? void 0 : k.vs[0]) != null ? _ : "", C = e.node(G), B = e.node(N);
    if (C.dummy === "edge" && B.dummy === "edge" && ((O = C.edgeObj) == null ? void 0 : O.v) === ((j = B.edgeObj) == null ? void 0 : j.v) && ((R = C.edgeObj) == null ? void 0 : R.w) === ((I = B.edgeObj) == null ? void 0 : I.w)) if (C.edgeLabel.reversed) {
      g[N] = h[v], h.splice(v, 1), v--;
      break;
    } else g[G] || (g[G] = h[x], h.splice(x, 1), x--);
    else m = true;
  }
  let L = Ge(h, g, i, e, s);
  if (u && d) {
    L.vs = [u, L.vs, d].flat(1);
    let v = e.predecessors(u);
    if (v && v.length) {
      let x = e.node(v[0]), G = e.predecessors(d), N = e.node(G[0]);
      Object.hasOwn(L, "barycenter") || (L.barycenter = 0, L.weight = 0), L.barycenter = (L.barycenter * L.weight + x.order + N.order) / (L.weight + 2), L.weight += 2;
    }
  }
  return Object.defineProperty(L, "result", { value: L, enumerable: false, configurable: true, writable: true }), Object.defineProperty(L, "usedBias", { value: m, enumerable: false, configurable: true, writable: true }), L;
}
function Wt(e, n) {
  e.forEach((t) => {
    t.vs = t.vs.flatMap((r) => n[r] ? n[r].vs : r);
  });
}
function Xt(e, n) {
  e.barycenter !== void 0 ? (e.barycenter = (e.barycenter * e.weight + n.barycenter * n.weight) / (e.weight + n.weight), e.weight += n.weight) : (e.barycenter = n.barycenter, e.weight = n.weight);
}
function ve(e, n, t, r) {
  r || (r = e.nodes());
  let o = zt(e), i = new T({ compound: true }).setGraph({ root: o }).setDefaultNodeLabel((s) => e.node(s));
  return r.forEach((s) => {
    let a = e.node(s), l = e.parent(s);
    if (a.rank === n || a.minRank <= n && n <= a.maxRank) {
      i.setNode(s), i.setParent(s, l || o);
      let u = e[t](s);
      u && u.forEach((d) => {
        let c = d.v === s ? d.w : d.v, f = i.edge(c, s), h = f !== void 0 ? f.weight : 0;
        i.setEdge(c, s, { weight: e.edge(d).weight + h });
      }), Object.hasOwn(a, "minRank") && i.setNode(s, { borderLeft: a.borderLeft[n], borderRight: a.borderRight[n] });
    }
  }), i;
}
function zt(e) {
  let n;
  for (; e.hasNode(n = $("_root")); ) ;
  return n;
}
function ke(e, n, t) {
  let r = {}, o;
  t.forEach((i) => {
    let s = e.parent(i), a, l;
    for (; s; ) {
      if (a = e.parent(s), a ? (l = r[a], r[a] = s) : (l = o, o = s), l && l !== s) {
        n.setEdge(l, s);
        return;
      }
      s = a;
    }
  });
}
function re(e, n = {}, t = null) {
  if (typeof n.customOrder == "function") {
    n.customOrder(e, re);
    return;
  }
  let r = de(e), o = yn(e, D(1, r + 1), "inEdges"), i = yn(e, D(r, -1, -1), "outEdges"), s = Le(e, t);
  if (wn(e, s), n.disableOptimalOrderHeuristic) return;
  let a = Number.POSITIVE_INFINITY, l, u = n.constraints || [];
  for (let d = 0, c = 0; c < 4; ++d, ++c) {
    Ht(d % 2 ? o : i, d % 4 >= 2, u, t), s = P(e);
    let f = ye(e, s);
    f < a ? (c = 0, l = Object.assign({}, s), a = f) : f === a && (l = structuredClone(s));
  }
  wn(e, l);
}
function yn(e, n, t) {
  let r = /* @__PURE__ */ new Map(), o = (i, s) => {
    r.has(i) || r.set(i, []), r.get(i).push(s);
  };
  for (let i of e.nodes()) {
    let s = e.node(i);
    if (typeof s.rank == "number" && o(s.rank, i), typeof s.minRank == "number" && typeof s.maxRank == "number") for (let a = s.minRank; a <= s.maxRank; a++) a !== s.rank && o(a, i);
  }
  return n.map(function(i) {
    return ve(e, i, t, r.get(i) || []);
  });
}
function Ht(e, n, t, r) {
  let o = true, i = new T();
  e.forEach(function(s) {
    t.forEach((d) => i.setEdge(d.left, d.right));
    let a = s.graph().root, { result: l, usedBias: u } = te(s, a, i, r, o);
    n && u && (o = !o), l.vs.forEach((d, c) => s.node(d).order = c), ke(s, i, l.vs);
  });
}
function wn(e, n) {
  Object.values(n).forEach((t) => t.forEach((r, o) => e.node(r).order = o));
}
function qt(e, n) {
  let t = {};
  function r(o, i) {
    let s = 0, a = 0, l = o.length, u = i[i.length - 1];
    return i.forEach((d, c) => {
      let f = Ut(e, d), h = f ? e.node(f).order : l;
      (f || d === u) && (i.slice(a, c + 1).forEach((g) => {
        let m = e.predecessors(g);
        m && m.forEach((L) => {
          let y = e.node(L), b = y.order;
          (b < s || h < b) && !(y.dummy && e.node(g).dummy) && Gn(t, L, g);
        });
      }), a = c + 1, s = h);
    }), i;
  }
  return n.length && n.reduce(r), t;
}
function $t(e, n) {
  let t = {};
  function r(a) {
    var l;
    return ((l = e.node(a)) == null ? void 0 : l.dummy) === "border";
  }
  if (!e.nodes().some(r)) return t;
  function i(a, l, u, d, c) {
    D(l, u).forEach((f) => {
      let h = a[f];
      if (h !== void 0 && e.node(h).dummy) {
        let g = e.predecessors(h);
        g && g.forEach((m) => {
          if (m === void 0) return;
          let L = e.node(m);
          L.dummy && (L.order < d || L.order > c) && Gn(t, m, h);
        });
      }
    });
  }
  function s(a, l) {
    let u = -1, d = -1, c = 0;
    return l.forEach((f, h) => {
      if (r(f)) {
        let g = e.predecessors(f);
        if (g && g.length) {
          let m = g[0];
          if (m === void 0) return;
          d = e.node(m).order, i(l, c, h, u, d), c = h, u = d;
        }
      }
      i(l, c, l.length, d, a.length);
    }), l;
  }
  return n.length && n.reduce(s), t;
}
function Ut(e, n) {
  if (e.node(n).dummy) {
    let t = e.predecessors(n);
    if (t) return t.find((r) => e.node(r).dummy);
  }
}
function Gn(e, n, t) {
  if (n > t) {
    let o = n;
    n = t, t = o;
  }
  let r = e[n];
  r || (e[n] = r = {}), r[t] = true;
}
function Jt(e, n, t) {
  if (n > t) {
    let o = n;
    n = t, t = o;
  }
  let r = e[n];
  return r !== void 0 && Object.hasOwn(r, t);
}
function Kt(e, n, t, r, o) {
  let i = {}, s = {}, a = {};
  return n.forEach((l) => {
    l.forEach((u, d) => {
      i[u] = u, s[u] = u, a[u] = d;
    });
  }), n.forEach((l) => {
    let u = -1, d = -1, c = false, f = l, h = l.findIndex((g) => (o == null ? void 0 : o.includes(g)) || Nn(g, e, o));
    h > 0 && (f = [l[h], ...l.slice(0, h), ...l.slice(h + 1)], c = true), f.forEach((g) => {
      var L;
      let m = r(g);
      if (m && m.length) {
        o != null && o.includes(g) && (m = m.filter((p) => Nn(p, e, o)));
        let y = m.sort((p, E) => {
          let w = a[p], k = a[E];
          return (w !== void 0 ? w : 0) - (k !== void 0 ? k : 0);
        }), b = (y.length - 1) / 2;
        for (let p = Math.floor(b), E = Math.ceil(b); p <= E; ++p) {
          let w = y[p];
          if (w === void 0) continue;
          let k = a[w];
          if (k !== void 0 && s[g] === g && u < k && a[w] !== d && !Jt(t, g, w)) {
            let _ = i[w];
            _ !== void 0 && (s[w] = g, s[g] = i[g] = _, u = k, c && (u = -1, d = (L = a[w]) != null ? L : -1, c = false));
          }
        }
      }
    });
  }), { root: i, align: s };
}
function Qt(e, n, t, r, o = false) {
  let i = {}, s = Zt(e, n, t, o), a = o ? "borderLeft" : "borderRight";
  function l(h, g) {
    let m = s.nodes().slice(), L = {}, y = m.pop();
    for (; y; ) {
      if (L[y]) h(y);
      else {
        L[y] = true, m.push(y);
        for (let b of g(y)) m.push(b);
      }
      y = m.pop();
    }
  }
  function u(h) {
    let g = s.inEdges(h);
    g ? i[h] = g.reduce((m, L) => {
      var p;
      let y = (p = i[L.v]) != null ? p : 0, b = s.edge(L);
      return Math.max(m, y + (b !== void 0 ? b : 0));
    }, 0) : i[h] = 0;
  }
  function d(h) {
    let g = s.outEdges(h), m = Number.POSITIVE_INFINITY;
    g && (m = g.reduce((y, b) => {
      let p = i[b.w], E = s.edge(b);
      return Math.min(y, (p !== void 0 ? p : 0) - (E !== void 0 ? E : 0));
    }, Number.POSITIVE_INFINITY));
    let L = e.node(h);
    m !== Number.POSITIVE_INFINITY && L.borderType !== a && (i[h] = Math.max(i[h] !== void 0 ? i[h] : 0, m));
  }
  function c(h) {
    return s.predecessors(h) || [];
  }
  function f(h) {
    return s.successors(h) || [];
  }
  return l(u, c), l(d, f), Object.keys(r).forEach((h) => {
    var m;
    let g = t[h];
    g !== void 0 && (i[h] = (m = i[g]) != null ? m : 0);
  }), i;
}
function Zt(e, n, t, r) {
  let o = new T(), i = e.graph(), s = rr(i.nodesep, i.edgesep, r);
  return n.forEach((a) => {
    let l;
    a.forEach((u) => {
      let d = t[u];
      if (d !== void 0) {
        if (o.setNode(d), l !== void 0) {
          let c = t[l];
          if (c !== void 0) {
            let f = o.edge(c, d);
            o.setEdge(c, d, Math.max(s(e, u, l), f || 0));
          }
        }
        l = u;
      }
    });
  }), o;
}
function er(e, n) {
  return Object.values(n).reduce((t, r) => {
    let o = Number.NEGATIVE_INFINITY, i = Number.POSITIVE_INFINITY;
    Object.entries(r).forEach(([a, l]) => {
      let u = or(e, a) / 2;
      o = Math.max(l + u, o), i = Math.min(l - u, i);
    });
    let s = o - i;
    return s < t[0] && (t = [s, r]), t;
  }, [Number.POSITIVE_INFINITY, null])[1];
}
function nr(e, n) {
  let t = Object.values(n), r = S(Math.min, t), o = S(Math.max, t);
  ["u", "d"].forEach((i) => {
    ["l", "r"].forEach((s) => {
      let a = i + s, l = e[a];
      if (!l || l === n) return;
      let u = Object.values(l), d = r - S(Math.min, u);
      s !== "l" && (d = o - S(Math.max, u)), d && (e[a] = X(l, (c) => c + d));
    });
  });
}
function tr(e, n = void 0) {
  let t = e.ul;
  return t ? X(t, (r, o) => {
    var s, a;
    if (n) {
      let l = n.toLowerCase(), u = e[l];
      if (u && u[o] !== void 0) return u[o];
    }
    let i = Object.values(e).map((l) => {
      let u = l[o];
      return u !== void 0 ? u : 0;
    }).sort((l, u) => l - u);
    return (((s = i[1]) != null ? s : 0) + ((a = i[2]) != null ? a : 0)) / 2;
  }) : {};
}
function vn(e, n) {
  let t = P(e), r = Object.assign(qt(e, t), $t(e, t)), o = {}, i;
  ["u", "d"].forEach((a) => {
    i = a === "u" ? t : Object.values(t).reverse(), ["l", "r"].forEach((l) => {
      l === "r" && (i = i.map((f) => Object.values(f).reverse()));
      let d = Kt(e, i, r, (f) => (a === "u" ? e.predecessors(f) : e.successors(f)) || [], n), c = Qt(e, i, d.root, d.align, l === "r");
      l === "r" && (c = X(c, (f) => -f)), o[a + l] = c;
    });
  });
  let s = er(e, o);
  return nr(o, s), tr(o, e.graph().align);
}
function rr(e, n, t) {
  return (r, o, i) => {
    let s = r.node(o), a = r.node(i), l = 0, u;
    if (l += s.width / 2, Object.hasOwn(s, "labelpos")) switch (s.labelpos.toLowerCase()) {
      case "l":
        u = -s.width / 2;
        break;
      case "r":
        u = s.width / 2;
        break;
    }
    if (u && (l += t ? u : -u), u = void 0, l += (s.dummy ? n : e) / 2, l += (a.dummy ? n : e) / 2, l += a.width / 2, Object.hasOwn(a, "labelpos")) switch (a.labelpos.toLowerCase()) {
      case "l":
        u = a.width / 2;
        break;
      case "r":
        u = -a.width / 2;
        break;
    }
    return u && (l += t ? u : -u), l;
  };
}
function or(e, n) {
  return e.node(n).width;
}
function Nn(e, n, t) {
  var s;
  if (!t) return false;
  let r = (s = n.node(e)) == null ? void 0 : s.edgeObj;
  if (!r || n.node(e).edgeLabel.reversed) return false;
  let o = t.indexOf(r == null ? void 0 : r.v), i = t.indexOf(r == null ? void 0 : r.w);
  return o !== -1 && i !== -1 && o === (i + 1) % t.length || o === (i - 1) % t.length;
}
function kn(e, n) {
  e = Z(e), ir(e), Object.entries(vn(e, n)).forEach(([t, r]) => e.node(t).x = r);
}
function ir(e) {
  let n = P(e), t = e.graph(), r = t.ranksep, o = t.rankalign, i = 0;
  n.forEach((s) => {
    let a = s.reduce((l, u) => {
      var c;
      let d = (c = e.node(u).height) != null ? c : 0;
      return l > d ? l : d;
    }, 0);
    s.forEach((l) => {
      let u = e.node(l);
      o === "top" ? u.y = i + u.height / 2 : o === "bottom" ? u.y = i + a - u.height / 2 : u.y = i + a / 2;
    }), i += a + r;
  });
}
var xn = /* @__PURE__ */ new WeakMap();
function Oe(e, n = {}) {
  return In(e, q, n), e;
}
function _n(e, n, t) {
  let r = n;
  for (; r !== void 0; ) {
    let o = e.parent(r);
    if (o === t) return r;
    r = o;
  }
}
function In(e, n, t) {
  var y;
  let r = e.nodes().filter((b) => e.children(b).length), o = {};
  r.forEach((b) => {
    let p = e.node(b);
    if (p && p.rankdir) {
      let E = new T({ multigraph: true, compound: true });
      E.setGraph({ rankdir: p.rankdir });
      let w = e.children(b);
      w.forEach((G) => {
        let N = { ...e.node(G) };
        E.setNode(G, N);
        let C = e.parent(G);
        C && C !== b && w.includes(C) && E.setParent(G, C);
      });
      let k = /* @__PURE__ */ new Set();
      e.edges().forEach((G) => {
        let N = _n(e, G.v, b), C = _n(e, G.w, b);
        if (N === G.v && C === G.w) E.setEdge(G, { ...e.edge(G) });
        else if (N && C && N !== C) {
          let B = `${N}\0${C}`;
          k.has(B) || (k.add(B), E.setEdge(N, C, { ...e.edge(G) }));
        }
      }), In(E, n, t);
      let _ = Rn(E);
      Cn(_, n, t, null), Tn(E, _);
      let O = 1 / 0, j = 1 / 0, R = -1 / 0, I = -1 / 0;
      E.nodes().forEach((G) => {
        if (G === b) return;
        let N = E.node(G);
        N && typeof N.x == "number" && typeof N.y == "number" && typeof N.width == "number" && typeof N.height == "number" && (O = Math.min(O, N.x - N.width / 2), R = Math.max(R, N.x + N.width / 2), j = Math.min(j, N.y - N.height / 2), I = Math.max(I, N.y + N.height / 2));
      }), (!isFinite(O) || !isFinite(j) || !isFinite(R) || !isFinite(I)) && (O = j = 0, R = I = 0);
      let v = R - O, x = I - j;
      o[b] = { minX: O, minY: j, maxX: R, maxY: I, width: v, height: x, offsetX: O, offsetY: j }, p._dagreClusterSubgraph = E;
    }
  });
  let i = [], s = (b) => {
    let p = [], E = (e.children(b) || []).filter((w) => w !== b);
    for (; E.length > 0; ) {
      let w = E.shift();
      p.push(w), (e.children(w) || []).filter((k) => k !== w).forEach((k) => E.push(k));
    }
    return p;
  }, a = /* @__PURE__ */ new Map();
  r.forEach((b) => {
    let p = e.node(b);
    p && p.rankdir && o[b] && a.set(b, (e.children(b) || []).filter((E) => E !== b));
  });
  let l = new Set([...a.values()].flat()), u = /* @__PURE__ */ new Map();
  a.forEach((b, p) => {
    l.has(p) || u.set(p, s(p));
  });
  let d = new Set([...u.values()].flat()), c = (b) => {
    for (let [p, E] of u) if (E.includes(b)) return p;
    return b;
  }, f = [];
  e.edges().forEach((b) => {
    (d.has(b.v) || d.has(b.w)) && f.push({ edge: b, label: e.edge(b) });
  });
  let h = /* @__PURE__ */ new Map();
  d.forEach((b) => {
    let p = e.parent(b);
    h.set(b, typeof p == "string" ? p : void 0);
  }), u.forEach((b, p) => {
    let E = e.node(p), w = [];
    b.forEach((O) => {
      let j = e.node(O);
      j && (w.push({ id: O, node: j, parent: h.get(O) }), e.removeNode(O));
    });
    let k = f.filter(({ edge: O }) => b.includes(O.v) || b.includes(O.w)), _ = o[p];
    E && (i.push({ clusterId: p, subgraph: E._dagreClusterSubgraph, bounds: _, children: b, removedNodes: w, removedEdges: k }), E.width = _.width, E.height = _.height);
  });
  let g = /* @__PURE__ */ new Set();
  f.forEach(({ edge: b, label: p }) => {
    let E = c(b.v), w = c(b.w);
    if (E !== w && e.hasNode(E) && e.hasNode(w)) {
      let k = `${E}\0${w}`;
      g.has(k) || (g.add(k), e.setEdge(E, w, { ...p, width: 0, height: 0 }));
    }
  });
  let m = Rn(e), L = Cn(m, n, t, (y = xn.get(e)) != null ? y : null);
  xn.set(e, L), Tn(e, m), g.forEach((b) => {
    let p = b.indexOf("\0"), E = b.slice(0, p), w = b.slice(p + 1);
    e.hasEdge(E, w) && e.removeEdge(E, w);
  }), i.forEach(({ clusterId: b, subgraph: p, bounds: E, removedNodes: w, removedEdges: k }) => {
    var v, x;
    let _ = e.node(b), O = (v = _ == null ? void 0 : _.x) != null ? v : 0, j = (x = _ == null ? void 0 : _.y) != null ? x : 0, R = (E.minX + E.maxX) / 2, I = (E.minY + E.maxY) / 2;
    w.forEach(({ id: G, node: N, parent: C }) => {
      e.setNode(G, N), C !== void 0 && e.setParent(G, C);
    }), k.forEach(({ edge: G, label: N }) => {
      e.setEdge(G, N);
    }), p.nodes().forEach((G) => {
      if (G === b) return;
      let N = p.node(G), C = e.node(G);
      C && N && typeof N.x == "number" && typeof N.y == "number" && (C.x = O + (N.x - R), C.y = j + (N.y - I));
    }), On(e, p, O - R, j - I), delete _._dagreClusterSubgraph;
  }), r.forEach((b) => {
    var w, k;
    let p = e.node(b), E = o[b];
    if (p && p.rankdir && p._dagreClusterSubgraph && E) {
      let _ = p._dagreClusterSubgraph, O = (w = p.x) != null ? w : 0, j = (k = p.y) != null ? k : 0, R = (E.minX + E.maxX) / 2, I = (E.minY + E.maxY) / 2;
      _.nodes().forEach((v) => {
        if (v === b) return;
        let x = _.node(v), G = e.node(v);
        if (G && x && typeof x.x == "number" && typeof x.y == "number") {
          let N = x.x - R, C = x.y - I;
          G.x = O + N, G.y = j + C;
        }
      }), On(e, _, O - R, j - I), delete p._dagreClusterSubgraph;
    }
  });
}
function On(e, n, t, r) {
  n.edges().forEach((o) => {
    if (!e.hasEdge(o)) return;
    let i = n.edge(o), s = e.edge(o);
    s.points = i.points.map((a) => ({ x: a.x + t, y: a.y + r })), Object.hasOwn(i, "x") && (s.x = i.x + t, s.y = i.y + r);
  });
}
function Cn(e, n, t, r = null) {
  var l, u;
  let o = (t == null ? void 0 : t.useDynamic) !== false, i = o && (l = r == null ? void 0 : r.graph) != null ? l : null, s = o && (u = r == null ? void 0 : r.rawNodes) != null ? u : null;
  n("    makeSpaceForEdgeLabels", () => hr(e)), n("    removeSelfEdges", () => Nr(e)), n("    acyclic", () => Ue(e, i)), n("    nestingGraph.run", () => un(e)), n("    rank", () => dn(Z(e))), n("    injectEdgeLabelProxies", () => br(e)), n("    removeEmptyRanks", () => We(e)), n("    nestingGraph.cleanup", () => fn(e)), n("    normalizeRanks", () => Be(e)), n("    assignRankMinMax", () => gr(e)), n("    removeEdgeLabelProxies", () => pr(e)), n("    normalize.run", () => Ke(e)), n("    parentDummyChains", () => ln(e)), n("    addBorderSegments", () => bn(e)), n("    order", () => re(e, t, s)), n("    insertSelfEdges", () => Gr(e)), n("    adjustCoordinateSystem", () => pn(e)), n("    position", () => kn(e, t.corePath)), n("    positionSelfEdges", () => vr(e));
  let a = JSON.parse(JSON.stringify(e._nodes));
  return n("    removeBorderNodes", () => wr(e)), n("    normalize.undo", () => Qe(e)), n("    fixupEdgeLabelCoords", () => Lr(e)), n("    undoCoordinateSystem", () => mn(e)), n("    translateGraph", () => mr(e)), n("    assignNodeIntersects", () => Er(e)), n("    reversePoints", () => yr(e)), n("    acyclic.undo", () => Je(e)), { graph: e, rawNodes: a };
}
function Tn(e, n) {
  e.nodes().forEach((t) => {
    let r = e.node(t), o = n.node(t);
    r && (r.x = o.x, r.y = o.y, r.order = o.order, r.rank = o.rank, n.children(t).length && (r.width = o.width, r.height = o.height));
  }), e.edges().forEach((t) => {
    let r = e.edge(t), o = n.edge(t);
    r.points = o.points, Object.hasOwn(o, "x") && (r.x = o.x, r.y = o.y);
  }), e.graph().width = n.graph().width, e.graph().height = n.graph().height;
}
var sr = ["nodesep", "edgesep", "ranksep", "marginx", "marginy"];
var ar = { ranksep: 50, edgesep: 20, nodesep: 50, rankdir: "TB", rankalign: "center" };
var dr = ["acyclicer", "ranker", "rankdir", "align", "rankalign"];
var lr = ["width", "height", "rank"];
var jn = { width: 0, height: 0 };
var ur = ["minlen", "weight", "width", "height", "labeloffset"];
var cr = { minlen: 1, weight: 1, width: 0, height: 0, labeloffset: 10, labelpos: "r" };
var fr = ["labelpos"];
function Rn(e) {
  let n = new T({ multigraph: true, compound: true }), t = _e(e.graph());
  return n.setGraph(Object.assign({}, ar, xe(t, sr), W(t, dr))), e.nodes().forEach((r) => {
    let o = _e(e.node(r)), i = xe(o, lr);
    Object.keys(jn).forEach((a) => {
      i[a] === void 0 && (i[a] = jn[a]);
    }), n.setNode(r, i);
    let s = e.parent(r);
    s !== void 0 && n.setParent(r, s);
  }), e.edges().forEach((r) => {
    let o = _e(e.edge(r));
    n.setEdge(r, Object.assign({}, cr, xe(o, ur), W(o, fr)));
  }), n;
}
function hr(e) {
  let n = e.graph();
  n.ranksep /= 2, e.edges().forEach((t) => {
    var o;
    let r = e.edge(t);
    r.minlen *= 2, ((o = r.labelpos) != null ? o : "r").toLowerCase() !== "c" && (n.rankdir === "TB" || n.rankdir === "BT" ? r.width += r.labeloffset : r.height += r.labeloffset);
  });
}
function br(e) {
  e.edges().forEach((n) => {
    let t = e.edge(n);
    if (t.width && t.height) {
      let r = e.node(n.v), i = { rank: (e.node(n.w).rank - r.rank) / 2 + r.rank, e: n };
      M(e, "edge-proxy", i, "_ep");
    }
  });
}
function gr(e) {
  let n = 0;
  e.nodes().forEach((t) => {
    let r = e.node(t);
    r.borderTop && (r.minRank = e.node(r.borderTop).rank, r.maxRank = e.node(r.borderBottom).rank, n = Math.max(n, r.maxRank));
  }), e.graph().maxRank = n;
}
function pr(e) {
  e.nodes().forEach((n) => {
    let t = e.node(n);
    if (t.dummy === "edge-proxy") {
      let r = t;
      e.edge(r.e).labelRank = t.rank, e.removeNode(n);
    }
  });
}
function mr(e) {
  let n = Number.POSITIVE_INFINITY, t = 0, r = Number.POSITIVE_INFINITY, o = 0, i = e.graph(), s = i.marginx || 0, a = i.marginy || 0;
  function l(u) {
    let d = u.x, c = u.y, f = u.width, h = u.height;
    n = Math.min(n, d - f / 2), t = Math.max(t, d + f / 2), r = Math.min(r, c - h / 2), o = Math.max(o, c + h / 2);
  }
  e.nodes().forEach((u) => l(e.node(u))), e.edges().forEach((u) => {
    let d = e.edge(u);
    Object.hasOwn(d, "x") && l(d);
  }), n -= s, r -= a, e.nodes().forEach((u) => {
    let d = e.node(u);
    d.x -= n, d.y -= r;
  }), e.edges().forEach((u) => {
    let d = e.edge(u);
    d.points.forEach((c) => {
      c.x -= n, c.y -= r;
    }), Object.hasOwn(d, "x") && (d.x -= n), Object.hasOwn(d, "y") && (d.y -= r);
  }), i.width = t - n + s, i.height = o - r + a;
}
function Er(e) {
  e.edges().forEach((n) => {
    if (n.v === n.w) return;
    let t = e.edge(n), r = e.node(n.v), o = e.node(n.w), i, s;
    t.points ? (i = t.points[0], s = t.points[t.points.length - 1]) : (t.points = [], i = o, s = r), t.points.unshift(se(r, i)), t.points.push(se(o, s));
  });
}
function Lr(e) {
  e.edges().forEach((n) => {
    let t = e.edge(n);
    if (Object.hasOwn(t, "x")) switch ((t.labelpos === "l" || t.labelpos === "r") && (t.width -= t.labeloffset), t.labelpos) {
      case "l":
        t.x -= t.width / 2 + t.labeloffset;
        break;
      case "r":
        t.x += t.width / 2 + t.labeloffset;
        break;
    }
  });
}
function yr(e) {
  e.edges().forEach((n) => {
    let t = e.edge(n);
    t.reversed && t.points.reverse();
  });
}
function wr(e) {
  e.nodes().forEach((n) => {
    if (e.children(n).length) {
      let t = e.node(n), r = e.node(t.borderTop), o = e.node(t.borderBottom), i = e.node(t.borderLeft[t.borderLeft.length - 1]), s = e.node(t.borderRight[t.borderRight.length - 1]);
      t.width = Math.abs(s.x - i.x), t.height = Math.abs(o.y - r.y), t.x = i.x + t.width / 2, t.y = r.y + t.height / 2;
    }
  }), e.nodes().forEach((n) => {
    e.node(n).dummy === "border" && e.removeNode(n);
  });
}
function Nr(e) {
  e.edges().forEach((n) => {
    if (n.v === n.w) {
      let t = e.node(n.v);
      t.selfEdges || (t.selfEdges = []), t.selfEdges.push({ e: n, label: e.edge(n) }), e.removeEdge(n);
    }
  });
}
function Gr(e) {
  P(e).forEach((t) => {
    let r = 0;
    t.forEach((o, i) => {
      let s = e.node(o);
      typeof s.rank != "number" && (s.rank = 0), s.order = i + r, (s.selfEdges || []).forEach((a) => {
        M(e, "selfedge", { width: a.label.width, height: a.label.height, rank: s.rank, order: i + ++r, e: a.e, edgeLabel: a.label }, "_se"), (!Array.isArray(a.label.points) || a.label.points.length !== 7) && (a.label.points = [{ x: 0, y: -10 }, { x: 0, y: -10 }, { x: 0, y: 0 }, { x: 0, y: 10 }, { x: 0, y: 10 }, { x: 0, y: 0 }, { x: 0, y: 0 }]);
      }), delete s.selfEdges;
    });
  });
}
function vr(e) {
  e.nodes().forEach((n) => {
    let t = e.node(n), r = (o) => typeof o == "number" && isFinite(o);
    if (t.dummy === "selfedge") {
      let o = t, i = e.node(o.e.v), s = r(i == null ? void 0 : i.x) ? i.x : 0, a = r(i == null ? void 0 : i.y) ? i.y : 0, l = r(i == null ? void 0 : i.width) ? i.width : 0, u = r(i == null ? void 0 : i.height) ? i.height : 0, d = r(t.x) ? t.x : s, c = r(t.y) ? t.y : a, f = l / 2, h = u / 2;
      o.edgeLabel.points = [{ x: d + f, y: c - h }, { x: d + f, y: c - h }, { x: d, y: c }, { x: d - f, y: c + h }, { x: d - f, y: c + h }, { x: d, y: c }, { x: d, y: c }], o.edgeLabel.x = d, o.edgeLabel.y = c, e.setEdge(o.e, o.edgeLabel), e.removeNode(n);
    } else t && Array.isArray(t.selfEdges) && t.selfEdges.forEach((o) => {
      if (!Array.isArray(o.label.points) || o.label.points.length !== 7) {
        let i = r(t.x) ? t.x : 0, s = r(t.y) ? t.y : 0, a = r(t.width) ? t.width : 0, l = r(t.height) ? t.height : 0, u = a / 2, d = l / 2;
        o.label.points = [{ x: i + u, y: s - d }, { x: i + u, y: s - d }, { x: i, y: s }, { x: i - u, y: s + d }, { x: i - u, y: s + d }, { x: i, y: s }, { x: i, y: s }];
      }
    });
  });
}
function xe(e, n) {
  return X(W(e, n), Number);
}
function _e(e) {
  let n = {};
  return e && Object.entries(e).forEach(([t, r]) => {
    typeof t == "string" && (t = t.toLowerCase()), n[t] = r;
  }), n;
}
function Ce(e) {
  let n = P(e), t = new T({ compound: true, multigraph: true }).setGraph({});
  return e.nodes().forEach((r) => {
    t.setNode(r, { label: r }), t.setParent(r, "layer" + e.node(r).rank);
  }), e.edges().forEach((r) => t.setEdge(r.v, r.w, {}, r.name)), n.forEach((r, o) => {
    let i = "layer" + o;
    t.setNode(i, { rank: "same" }), r.reduce((s, a) => (t.setEdge(s, a, { style: "invis" }), a));
  }), t;
}
var kr = { graphlib: ie, version: ue, layout: Oe, debug: Ce, util: { time: le, notime: q } };
var $o = kr;

// src/server/board.ts
var KIND_NAMES = [
  "service",
  "database",
  "queue",
  "cache",
  "client",
  "storage",
  "external",
  "generic",
  "decision"
];
var KINDS = {
  service: { shape: "rectangle", bg: "#d0ebff", stroke: "#1971c2" },
  database: { shape: "ellipse", bg: "#d3f9d8", stroke: "#2f9e44" },
  queue: { shape: "rectangle", bg: "#fff3bf", stroke: "#f08c00" },
  cache: { shape: "rectangle", bg: "#ffe3e3", stroke: "#e03131" },
  client: { shape: "rectangle", bg: "#f1f3f5", stroke: "#495057" },
  storage: { shape: "ellipse", bg: "#e5dbff", stroke: "#6741d9" },
  external: { shape: "rectangle", bg: "transparent", stroke: "#495057", dashed: true },
  generic: { shape: "rectangle", bg: "transparent", stroke: "#1e1e1e" },
  decision: { shape: "diamond", bg: "#fff9db", stroke: "#f08c00" }
};
var COLORS = {
  black: { stroke: "#1e1e1e", bg: "#e9ecef" },
  gray: { stroke: "#495057", bg: "#e9ecef" },
  red: { stroke: "#e03131", bg: "#ffc9c9" },
  pink: { stroke: "#c2255c", bg: "#fcc2d7" },
  purple: { stroke: "#6741d9", bg: "#d0bfff" },
  blue: { stroke: "#1971c2", bg: "#a5d8ff" },
  cyan: { stroke: "#0c8599", bg: "#99e9f2" },
  teal: { stroke: "#099268", bg: "#96f2d7" },
  green: { stroke: "#2f9e44", bg: "#b2f2bb" },
  yellow: { stroke: "#f08c00", bg: "#ffec99" },
  orange: { stroke: "#e8590c", bg: "#ffd8a8" },
  white: { stroke: "#ffffff", bg: "#ffffff" }
};
var ICONS = {
  user: "\u{1F464}",
  person: "\u{1F464}",
  users: "\u{1F465}",
  team: "\u{1F465}",
  cloud: "\u2601\uFE0F",
  database: "\u{1F6E2}\uFE0F",
  db: "\u{1F6E2}\uFE0F",
  queue: "\u{1F4E8}",
  message: "\u2709\uFE0F",
  mail: "\u{1F4E7}",
  email: "\u{1F4E7}",
  browser: "\u{1F310}",
  web: "\u{1F310}",
  globe: "\u{1F30D}",
  phone: "\u{1F4F1}",
  mobile: "\u{1F4F1}",
  laptop: "\u{1F4BB}",
  desktop: "\u{1F5A5}\uFE0F",
  server: "\u{1F5A5}\uFE0F",
  lock: "\u{1F512}",
  key: "\u{1F511}",
  shield: "\u{1F6E1}\uFE0F",
  file: "\u{1F4C4}",
  document: "\u{1F4C4}",
  folder: "\u{1F4C1}",
  gear: "\u2699\uFE0F",
  settings: "\u2699\uFE0F",
  clock: "\u23F0",
  timer: "\u23F1\uFE0F",
  bolt: "\u26A1",
  fast: "\u26A1",
  fire: "\u{1F525}",
  warning: "\u26A0\uFE0F",
  money: "\u{1F4B0}",
  payment: "\u{1F4B3}",
  card: "\u{1F4B3}",
  chart: "\u{1F4CA}",
  metrics: "\u{1F4C8}",
  search: "\u{1F50D}",
  bell: "\u{1F514}",
  robot: "\u{1F916}",
  ai: "\u{1F916}",
  star: "\u2B50",
  check: "\u2705",
  cross: "\u274C",
  question: "\u2753",
  idea: "\u{1F4A1}",
  bug: "\u{1F41E}",
  puzzle: "\u{1F9E9}",
  package: "\u{1F4E6}",
  box: "\u{1F4E6}",
  link: "\u{1F517}",
  camera: "\u{1F4F7}",
  image: "\u{1F5BC}\uFE0F",
  clipboard: "\u{1F4CB}",
  upload: "\u2B06\uFE0F",
  download: "\u2B07\uFE0F",
  home: "\u{1F3E0}",
  cart: "\u{1F6D2}",
  eye: "\u{1F441}\uFE0F",
  trash: "\u{1F5D1}\uFE0F",
  calendar: "\u{1F4C5}",
  pin: "\u{1F4CC}",
  flag: "\u{1F6A9}",
  rocket: "\u{1F680}",
  tools: "\u{1F6E0}\uFE0F",
  api: "\u{1F50C}",
  plug: "\u{1F50C}",
  cache: "\u26A1",
  log: "\u{1F4DC}"
};
function iconFor(icon) {
  if (!icon) return "";
  const k = String(icon).trim();
  return ICONS[k.toLowerCase()] || (/[^\x00-\x7f]/.test(k) && k.length <= 8 ? k : "");
}
var FONT_SIZES = { small: 16, medium: 20, large: 28, xl: 36 };
var SIDES = ["below", "above", "left", "right", "inside", "over"];
var ITEM_TYPES = [
  "text",
  "list",
  "sticky",
  "rectangle",
  "ellipse",
  "diamond",
  "icon",
  "line",
  "arrow",
  "freedraw",
  "image"
];
function resolveFontSize(v, fallback) {
  if (typeof v === "number") return v;
  if (v && v in FONT_SIZES) return FONT_SIZES[v];
  return fallback;
}
function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";
}
function cleanText(t) {
  return String(t ?? "").replace(/\\n/g, "\n").split("\n").map((l) => l.trim().replace(/^[-*]\s+/, "\u2022 ")).filter((l, i, a) => l || i > 0 && i < a.length - 1).join("\n");
}
function formatEdgeLabel(label) {
  if (!label) return void 0;
  const cleaned = cleanText(label).trim();
  return cleaned ? wrap(cleaned, 14) : void 0;
}
function wrap(text, max) {
  const out = [];
  for (const para of String(text).split("\n")) {
    const bullet = para.startsWith("\u2022 ");
    const words = para.split(/\s+/).filter(Boolean);
    let line = "";
    for (const w of words) {
      if (line && (line + " " + w).length > max) {
        out.push(line);
        line = (bullet ? "  " : "") + w;
      } else line = line ? `${line} ${w}` : w;
    }
    out.push(line);
  }
  return out.join("\n");
}
var CHAR_W = 13.4;
var LINE_H = 25;
var IMPORTANCE = {
  core: { scale: 1.3, font: 26, stroke: 3 },
  normal: { scale: 1, font: 20, stroke: 2 },
  detail: { scale: 0.85, font: 16, stroke: 1.5 }
};
function sizeFor(label, kind, importance = "normal") {
  const imp = IMPORTANCE[importance] || IMPORTANCE.normal;
  const k = imp.font / 20;
  const lines = String(label).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  const tw = longest * CHAR_W * k;
  const th = lines.length * LINE_H * k;
  const s = imp.scale;
  const shape = (KINDS[kind] || KINDS.generic).shape;
  if (shape === "diamond") return { w: Math.round(Math.max(190 * s, tw * 2 + 40)), h: Math.round(Math.max(110 * s, th * 2 + 40)) };
  if (shape === "ellipse") return { w: Math.round(Math.max(170 * s, tw * 1.45 + 40)), h: Math.round(Math.max(86 * s, th * 1.45 + 34)) };
  return { w: Math.round(Math.max(140 * s, tw + 48 * s)), h: Math.round(Math.max(64 * s, th + 36 * s)) };
}
function noteSize(text) {
  const lines = String(text).split("\n");
  const longest = Math.max(...lines.map((l) => l.length));
  return { w: Math.round(Math.max(160, longest * 10.8 + 36)), h: Math.round(lines.length * 21 + 32) };
}
var EDGE_FONT_W = 10.8;
function edgeLabelSize(label) {
  if (!label) return { w: 0, h: 0 };
  const lines = String(label).split("\n");
  return { w: Math.round(Math.max(...lines.map((l) => l.length)) * EDGE_FONT_W + 16), h: lines.length * 20 + 8 };
}
var overlaps = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
function segHitsRect([x1, y1], [x2, y2], r) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks = [
    [-dx, x1 - r.x],
    [dx, r.x + r.w - x1],
    [-dy, y1 - r.y],
    [dy, r.y + r.h - y1]
  ];
  for (const [p, q2] of checks) {
    if (p === 0) {
      if (q2 < 0) return false;
      continue;
    }
    const t = q2 / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}
function centerOn(points, label) {
  if (!label || points.length < 2) return points;
  let best = 0;
  let bd = Infinity;
  points.forEach(([x, y], i) => {
    const d = Math.hypot(x - label.x, y - label.y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  let a;
  let b;
  if (bd < 2 && best > 0 && best < points.length - 1) {
    a = points.slice(0, best + 1);
    b = points.slice(best);
  } else {
    const mid = [label.x, label.y];
    let si = 0;
    let sd = Infinity;
    for (let i = 1; i < points.length; i++) {
      const d = Math.hypot((points[i][0] + points[i - 1][0]) / 2 - mid[0], (points[i][1] + points[i - 1][1]) / 2 - mid[1]);
      if (d < sd) {
        sd = d;
        si = i;
      }
    }
    a = [...points.slice(0, si), mid];
    b = [mid, ...points.slice(si)];
  }
  const pad = (arr) => {
    let li = 1;
    let ld = -1;
    for (let i = 1; i < arr.length; i++) {
      const d = Math.hypot(arr[i][0] - arr[i - 1][0], arr[i][1] - arr[i - 1][1]);
      if (d > ld) {
        ld = d;
        li = i;
      }
    }
    const m = [(arr[li][0] + arr[li - 1][0]) / 2, (arr[li][1] + arr[li - 1][1]) / 2];
    arr.splice(li, 0, m);
  };
  while (a.length < b.length) pad(a);
  while (b.length < a.length) pad(b);
  return [...a, ...b.slice(1)];
}
function placeRel(a, place, w, h, obstacles) {
  const side = place.side || "below";
  const gap = place.gap ?? 28;
  const al = place.align;
  const ax = al === "start" ? a.x : al === "end" ? a.x + a.w - w : a.x + a.w / 2 - w / 2;
  const ay = al === "start" ? a.y : al === "end" ? a.y + a.h - h : a.y + a.h / 2 - h / 2;
  if (side === "over" || side === "inside") {
    const y = side === "inside" ? Math.max(a.y + 8, a.y + a.h - h - 10) : a.y + a.h / 2 - h / 2;
    return { x: a.x + a.w / 2 - w / 2, y };
  }
  const at2 = (d) => side === "below" ? { x: ax, y: a.y + a.h + d } : side === "above" ? { x: ax, y: a.y - h - d } : side === "right" ? { x: a.x + a.w + d, y: ay } : { x: a.x - w - d, y: ay };
  for (let k = 0; k < 20; k++) {
    const r = { ...at2(gap + k * 24), w, h };
    if (!obstacles.some((o) => overlaps(r, o, 16) && !overlaps(o, a, -1))) return r;
  }
  return at2(gap);
}
function clipRect(r, p) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = p[0] - cx;
  const dy = p[1] - cy;
  if (!dx && !dy) return [Math.round(cx), Math.round(cy)];
  const sx = dx ? (r.w / 2 + 4) / Math.abs(dx) : Infinity;
  const sy = dy ? (r.h / 2 + 4) / Math.abs(dy) : Infinity;
  const k = Math.min(sx, sy, 1);
  return [Math.round(cx + dx * k), Math.round(cy + dy * k)];
}
var textSize = (text, f) => {
  const lines = String(text).split("\n");
  const longest = Math.max(1, ...lines.map((l) => [...l].length));
  return { w: Math.round(longest * f * 0.68 + 12), h: Math.round(lines.length * f * 1.25 + 8) };
};
var shapeKind = {
  rectangle: "generic",
  ellipse: "database",
  diamond: "decision"
};
var sizeImportance = {
  small: "detail",
  medium: "normal",
  large: "core",
  xl: "core"
};
var Board = class {
  drawings;
  activeDrawing;
  drawingOrigins;
  components;
  edges;
  groups;
  notes;
  items;
  marks;
  order;
  pinned;
  highlights;
  direction;
  root;
  lastLayout;
  userElements;
  userSummary;
  files;
  rev;
  lastAdded;
  sides;
  defaultDrawingTitle;
  viewport;
  constructor() {
    this.viewport = null;
    this.reset();
  }
  reset() {
    this.viewport ??= null;
    this.drawings = /* @__PURE__ */ new Map();
    this.activeDrawing = "main";
    this.drawingOrigins = /* @__PURE__ */ new Map();
    this.defaultDrawingTitle = "Overview";
    this.components = /* @__PURE__ */ new Map();
    this.edges = /* @__PURE__ */ new Map();
    this.groups = /* @__PURE__ */ new Map();
    this.notes = /* @__PURE__ */ new Map();
    this.items = /* @__PURE__ */ new Map();
    this.marks = /* @__PURE__ */ new Map();
    this.order = /* @__PURE__ */ new Map();
    this.pinned = /* @__PURE__ */ new Map();
    this.highlights = /* @__PURE__ */ new Set();
    this.direction = "LR";
    this.root = null;
    this.lastLayout = null;
    this.userElements = [];
    this.userSummary = [];
    this.files = /* @__PURE__ */ new Map();
    this.rev = 0;
    this.lastAdded = null;
    this.sides = /* @__PURE__ */ new Map();
  }
  /** Migrate state left behind by an older hot-reloaded Board instance. */
  ensureMigrated(defaultTitle) {
    if (this.viewport === void 0) this.viewport = null;
    if (!(this.drawings instanceof Map)) this.drawings = /* @__PURE__ */ new Map();
    if (!this.activeDrawing) this.activeDrawing = "main";
    if (!(this.drawingOrigins instanceof Map)) this.drawingOrigins = /* @__PURE__ */ new Map();
    if (!this.defaultDrawingTitle) this.defaultDrawingTitle = "Overview";
    if (defaultTitle && defaultTitle !== "Overview") this.defaultDrawingTitle = defaultTitle;
    const resolvedTitle = defaultTitle || this.defaultDrawingTitle || "Overview";
    if (this.drawings.size === 0 && (this.components.size > 0 || this.items.size > 0)) {
      this.drawings.set("main", {
        id: "main",
        title: resolvedTitle,
        direction: this.direction || "LR",
        root: this.root ?? null,
        explicit: false,
        createdAt: Date.now(),
        lastAdded: this.lastAdded ?? null
      });
      this.activeDrawing = "main";
    }
    const fallback = this.activeDrawing || "main";
    for (const c of this.components.values()) if (!c.drawing) c.drawing = fallback;
    for (const it2 of this.items.values()) if (!it2.drawing) it2.drawing = fallback;
  }
  // ---- lookups -----------------------------------------------------------
  has(id) {
    return this.components.has(id) || this.items.has(id) || this.groups.has(id) || this.notes.has(id) || this.edges.has(id);
  }
  resolveDrawing(rawId) {
    if (rawId == null) return null;
    const raw = String(rawId).trim();
    if (!raw) return null;
    const direct = this.drawings.get(raw) || this.drawings.get(slug(raw));
    if (direct) return direct;
    const lower = raw.toLowerCase();
    for (const d of this.drawings.values()) {
      if (d.title.toLowerCase() === lower) return d;
    }
    return null;
  }
  newDrawingId(base) {
    const id = slug(base);
    if (!this.drawings.has(id) && !this.has(id)) return id;
    let n = 2;
    while (this.drawings.has(`${id}-${n}`) || this.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }
  ensureDrawing(rawId, defaultTitle = this.defaultDrawingTitle || "Overview") {
    this.ensureMigrated(defaultTitle);
    if (rawId !== void 0 && rawId !== "") {
      const found = this.resolveDrawing(rawId);
      if (!found) {
        const list = [...this.drawings.values()].map((d) => `${d.id} ("${d.title}")`).join(", ") || "none";
        throw new Error(`Unknown drawing "${rawId}". Existing drawings: ${list}. Call new_drawing to create one.`);
      }
      return found;
    }
    if (this.drawings.size === 0) {
      const d = {
        id: "main",
        title: defaultTitle,
        direction: this.direction || "LR",
        root: this.root ?? null,
        explicit: false,
        createdAt: Date.now(),
        lastAdded: this.lastAdded ?? null
      };
      this.drawings.set("main", d);
      this.activeDrawing = "main";
      return d;
    }
    return this.drawings.get(this.activeDrawing) || [...this.drawings.values()][0];
  }
  drawingOf(id) {
    if (this.components.has(id)) return this.components.get(id).drawing || this.activeDrawing || "main";
    if (this.items.has(id)) return this.items.get(id).drawing || this.activeDrawing || "main";
    if (this.groups.has(id)) {
      for (const m of this.groups.get(id).members) {
        const d = this.drawingOf(m);
        if (d) return d;
      }
    }
    if (this.notes.has(id)) return this.drawingOf(this.notes.get(id).target);
    if (this.edges.has(id)) return this.drawingOf(this.edges.get(id).from);
    return null;
  }
  resolve(id, preferredDrawing) {
    if (id == null) return null;
    const raw = String(id);
    const s = slug(raw);
    if (preferredDrawing) {
      for (const cand of [raw, s]) {
        if (this.has(cand) && this.drawingOf(cand) === preferredDrawing) return cand;
      }
      const scoped = `${preferredDrawing}-${s}`;
      if (this.has(scoped) && this.drawingOf(scoped) === preferredDrawing) return scoped;
    }
    for (const cand of [raw, s]) if (this.has(cand)) return cand;
    return null;
  }
  must(id, what = "anything", preferredDrawing) {
    const r = this.resolve(id, preferredDrawing);
    if (!r) throw new Error(`Nothing on the board has id "${id}" (looking for ${what}). Call read_board to see the ids.`);
    return r;
  }
  newId(base) {
    const id = slug(base);
    if (!this.has(id)) return id;
    let n = 2;
    while (this.has(`${id}-${n}`)) n++;
    return `${id}-${n}`;
  }
  normPlace(place, preferredDrawing) {
    if (!place || !place.relative_to) return void 0;
    const anchor = this.must(place.relative_to, "the thing to place it next to", preferredDrawing);
    const side = place.side && SIDES.includes(place.side) ? place.side : "below";
    return { anchor, side, gap: Number.isFinite(place.gap) ? place.gap : void 0, align: place.align };
  }
  normalizeLook(look) {
    const out = { ...look || {} };
    if (typeof out.link === "string") {
      const m = /^#drawing:(.+)$/i.exec(out.link.trim());
      if (m) {
        const d = this.resolveDrawing(m[1]);
        out.link = d ? `#drawing:${d.id}` : `#drawing:${slug(m[1])}`;
      }
    }
    return out;
  }
  // ---- drawings & mutations --------------------------------------------
  newDrawing({ id: rawId, title, direction, link_from }, defaultMainTitle = this.defaultDrawingTitle || "Overview") {
    this.ensureMigrated(defaultMainTitle);
    const cleanTitle = cleanText(title).trim() || `Drawing ${this.drawings.size + 1}`;
    const id = rawId ? this.newDrawingId(rawId) : this.newDrawingId(cleanTitle);
    const onlyEmptyImplicit = this.components.size === 0 && this.items.size === 0 && (this.drawings.size === 0 || this.drawings.size === 1 && ![...this.drawings.values()][0].explicit);
    if (onlyEmptyImplicit) {
      this.drawings.clear();
    } else if (this.drawings.size === 0) {
      const main = this.ensureDrawing(void 0, defaultMainTitle);
      main.explicit = true;
    } else {
      for (const existing of this.drawings.values()) existing.explicit = true;
    }
    const dir = direction || "LR";
    const d = {
      id,
      title: cleanTitle,
      direction: dir,
      root: null,
      explicit: true,
      createdAt: Date.now(),
      lastAdded: null
    };
    this.drawings.set(id, d);
    this.activeDrawing = id;
    this.direction = d.direction;
    this.root = d.root;
    let linkedFrom;
    if (link_from) {
      const fromId = this.must(link_from, "the element to link from");
      this.restyle(fromId, { link: `#drawing:${id}` });
      linkedFrom = fromId;
    }
    return { id, title: cleanTitle, ...linkedFrom ? { linkedFrom } : {} };
  }
  switchDrawing({ id: rawId, title }) {
    this.ensureMigrated();
    const d = this.resolveDrawing(rawId);
    if (!d) {
      const list = [...this.drawings.values()].map((x) => `${x.id} ("${x.title}")`).join(", ") || "none";
      throw new Error(`Unknown drawing "${rawId}". Existing drawings: ${list}.`);
    }
    this.activeDrawing = d.id;
    this.direction = d.direction;
    this.root = d.root;
    if (title && title.trim()) {
      d.title = cleanText(title).trim();
      d.explicit = true;
    }
    return { id: d.id, title: d.title };
  }
  clearDrawing(drawingId) {
    const ids = /* @__PURE__ */ new Set();
    for (const [cid, c] of this.components) if ((c.drawing || this.activeDrawing) === drawingId) ids.add(cid);
    for (const [iid, it2] of this.items) if ((it2.drawing || this.activeDrawing) === drawingId) ids.add(iid);
    for (const id of [...ids]) {
      if (this.has(id)) this.remove(id);
    }
    for (const [gid, g] of [...this.groups]) {
      if (g.members.length === 0) this.groups.delete(gid);
    }
    const d = this.drawings.get(drawingId);
    if (d) {
      d.lastAdded = null;
      d.root = null;
      if (this.activeDrawing === d.id) this.root = null;
    }
  }
  removeDrawing(drawingId) {
    this.clearDrawing(drawingId);
    this.drawings.delete(drawingId);
    if (this.activeDrawing === drawingId) {
      const first = [...this.drawings.values()][0];
      this.activeDrawing = first ? first.id : "main";
      this.direction = first ? first.direction : "LR";
      this.root = first ? first.root : null;
    }
  }
  pin(id, worldX, worldY) {
    if (!this.components.has(id) && !this.items.has(id)) return;
    const dId = this.drawingOf(id) || this.activeDrawing || "main";
    const origin = this.drawingOrigins.get(dId) || { x: 0, y: 0 };
    this.pinned.set(id, { x: Math.round(worldX - origin.x), y: Math.round(worldY - origin.y) });
  }
  addComponent({ id: rawId, label, kind = "service", near, importance, icon, look, place, drawing, connections }) {
    const placeAnchorId = place?.relative_to ? this.resolve(place.relative_to, this.activeDrawing) : null;
    const placeAnchorDrawing = placeAnchorId ? this.drawingOf(placeAnchorId) : null;
    const targetDrawing = drawing ? this.ensureDrawing(drawing) : placeAnchorDrawing ? this.ensureDrawing(placeAnchorDrawing) : this.ensureDrawing(void 0);
    let id = rawId ? slug(rawId) : slug(label);
    let renamedFrom;
    if (this.items.has(id) || this.groups.has(id)) {
      if (!rawId) id = this.newId(id);
      else throw new Error(`"${id}" is already used by something else on the board; pick another id.`);
    }
    if (this.components.has(id)) {
      const existing = this.components.get(id);
      const existingDrawing = existing.drawing || this.activeDrawing || "main";
      if (existingDrawing !== targetDrawing.id) {
        const scoped = `${targetDrawing.id}-${id}`;
        if (this.components.has(scoped) && (this.components.get(scoped).drawing || this.activeDrawing) === targetDrawing.id) {
          id = scoped;
        } else {
          renamedFrom = id;
          id = this.newId(scoped);
        }
      }
    }
    if (!KINDS[kind]) kind = "generic";
    const wrappedLabel = wrap(cleanText(label), KINDS[kind].shape === "rectangle" ? 16 : 14);
    const existed = this.components.has(id);
    const old = existed ? this.components.get(id) ?? {} : {};
    const prev = targetDrawing.lastAdded && targetDrawing.lastAdded !== id && this.drawingOf(targetDrawing.lastAdded) === targetDrawing.id ? targetDrawing.lastAdded : void 0;
    let resolvedNear;
    if (near) {
      const nr2 = this.resolve(near, targetDrawing.id);
      if (nr2 && this.drawingOf(nr2) === targetDrawing.id) resolvedNear = nr2;
    } else {
      const oldNear = old.near && this.drawingOf(old.near) === targetDrawing.id ? old.near : void 0;
      if (oldNear) {
        resolvedNear = oldNear;
      } else if (prev) {
        const prevComp = this.components.get(prev);
        const prevConnected = [...this.edges.values()].some((e) => e.from === prev || e.to === prev);
        const coreInDrawing = [...this.components.values()].find(
          (c) => c.id !== id && (c.drawing || this.activeDrawing) === targetDrawing.id && c.importance === "core"
        );
        resolvedNear = prevComp && prevComp.importance !== "core" && prevConnected && coreInDrawing ? coreInDrawing.id : prev;
      }
    }
    const resolvedImp = importance && IMPORTANCE[importance] ? importance : old.importance || "normal";
    this.components.set(id, {
      id,
      label: wrappedLabel,
      kind,
      importance: resolvedImp,
      near: resolvedNear,
      icon: icon !== void 0 ? iconFor(icon) : old.icon || "",
      look: this.normalizeLook({ ...old.look || {}, ...look || {} }),
      place: place ? this.normPlace(place, targetDrawing.id) : old.place,
      drawing: targetDrawing.id
    });
    const connectedEdges = [];
    if (connections?.length) {
      for (const conn of connections) {
        const from = conn.from || id;
        const to = conn.to || id;
        if (from === to) {
          throw new Error("Each connection on add_component must specify either 'from' or 'to' pointing to another existing item on the board.");
        }
        const res = this.connect({ from, to, label: conn.label, style: conn.style, look: conn.look });
        connectedEdges.push(res.id);
      }
    }
    if (!existed) {
      this.lastAdded = id;
      targetDrawing.lastAdded = id;
    }
    return {
      id,
      existed,
      drawing: targetDrawing.id,
      ...renamedFrom ? { renamedFrom } : {},
      ...connectedEdges.length ? { connectedEdges } : {}
    };
  }
  // Anything else you can draw on a whiteboard: text, a list, a sticky note,
  // a plain shape, an icon, a line, a freehand stroke or an image.
  drawItem({ id: rawId, type = "text", text, title, items, icon, points, width, height, src, place, look, drawing }, fileLoader) {
    if (!ITEM_TYPES.includes(type)) throw new Error(`Unknown type "${type}". Use one of: ${ITEM_TYPES.join(", ")}.`);
    const placeAnchorId = place?.relative_to ? this.resolve(place.relative_to, this.activeDrawing) : null;
    const placeAnchorDrawing = placeAnchorId ? this.drawingOf(placeAnchorId) : null;
    const targetDrawing = drawing ? this.ensureDrawing(drawing) : placeAnchorDrawing ? this.ensureDrawing(placeAnchorDrawing) : this.ensureDrawing(void 0);
    const base = rawId || title || text || items && items[0] || type;
    let id = rawId ? slug(rawId) : this.newId(base);
    let renamedFrom;
    if (rawId && this.items.has(id) && (this.items.get(id).drawing || this.activeDrawing || "main") !== targetDrawing.id) {
      const scoped = `${targetDrawing.id}-${id}`;
      if (this.items.has(scoped) && (this.items.get(scoped).drawing || this.activeDrawing) === targetDrawing.id) {
        id = scoped;
      } else {
        renamedFrom = id;
        id = this.newId(scoped);
      }
    }
    const existed = Boolean(rawId && this.items.has(id));
    if (!existed && this.has(id)) {
      if (rawId) {
        const scoped = `${targetDrawing.id}-${id}`;
        renamedFrom = id;
        id = this.newId(scoped);
      } else {
        throw new Error(`"${id}" is already on the board; use update/style/move to change it, or pick another id.`);
      }
    }
    const old = existed ? this.items.get(id) ?? {} : {};
    const it2 = { ...old, id, type, drawing: targetDrawing.id, look: this.normalizeLook({ ...old.look || {}, ...look || {} }) };
    if (text !== void 0) it2.text = cleanText(text);
    if (title !== void 0) it2.title = cleanText(title);
    if (items !== void 0) it2.items = items.map((x) => cleanText(x));
    if (icon !== void 0) it2.icon = iconFor(icon) || "";
    if (points !== void 0) it2.points = points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]);
    if (width !== void 0) it2.width = width;
    if (height !== void 0) it2.height = height;
    if (place !== void 0) it2.place = this.normPlace(place, targetDrawing.id);
    else if (!existed) {
      it2.near = targetDrawing.lastAdded && this.drawingOf(targetDrawing.lastAdded) === targetDrawing.id ? targetDrawing.lastAdded : void 0;
    }
    if (type === "list" && !it2.items?.length) {
      it2.items = String(it2.text || "").split(/\n|,\s*/).map((x) => x.replace(/^•\s*/, "").trim()).filter(Boolean);
    }
    if (type === "icon" && !it2.icon) it2.icon = iconFor(text) || "\u2753";
    if ((type === "line" || type === "arrow" || type === "freedraw") && !(it2.points && it2.points.length >= 2)) {
      it2.points = type === "freedraw" ? [[0, 0], [40, -10], [80, 5], [120, -5]] : [[0, 0], [it2.width || 160, 0]];
    }
    if (type === "image") {
      if (src !== void 0 && fileLoader) {
        const file = fileLoader(src);
        if (file) {
          this.files.set(file.id, file);
          it2.fileId = file.id;
          it2.aspect = file.aspect || 1;
        }
      }
      if (!it2.fileId) throw new Error("An image needs src: a local file path, an http(s) URL or a data: URL.");
    }
    this.items.set(id, it2);
    return { id, existed, drawing: targetDrawing.id, ...renamedFrom ? { renamedFrom } : {} };
  }
  // Raw Excalidraw elements, for anything the other tools don't cover.
  // Coordinates are relative to the top-left of relative_to, or absolute.
  drawRaw({ id: rawId, elements, relative_to, drawing }) {
    const anchorCandidate = relative_to ? this.resolve(relative_to, this.activeDrawing) : null;
    const anchorDrawing = anchorCandidate ? this.drawingOf(anchorCandidate) : null;
    const targetDrawing = drawing ? this.ensureDrawing(drawing) : anchorDrawing ? this.ensureDrawing(anchorDrawing) : this.ensureDrawing(void 0);
    const id = rawId ? this.newId(rawId) : this.newId("sketch");
    const anchor = relative_to ? this.must(relative_to, "the anchor", targetDrawing.id) : void 0;
    const allowed = /* @__PURE__ */ new Set(["rectangle", "ellipse", "diamond", "text", "arrow", "line", "freedraw", "frame"]);
    const els = elements.map((e, i) => {
      const t = String(e.type || "");
      if (!allowed.has(t)) throw new Error(`Element ${i} has type "${String(e.type)}"; use one of ${[...allowed].join(", ")}.`);
      return { ...e, type: t };
    });
    this.items.set(id, { id, type: "raw", elements: els, anchor, drawing: targetDrawing.id });
    return { id, drawing: targetDrawing.id };
  }
  connect({ from: rawFrom, to: rawTo, label, style = "solid", look }) {
    const from = this.resolve(rawFrom, this.activeDrawing);
    const to = this.resolve(rawTo, this.activeDrawing);
    for (const [end, raw] of [[from, rawFrom], [to, rawTo]]) {
      if (!end || !(this.components.has(end) || this.items.has(end) || this.notes.has(end))) {
        throw new Error(`Unknown thing "${raw}". Draw it first (add_component or draw), then connect.`);
      }
    }
    const f = from;
    const t = to;
    const id = `e-${f}-${t}`;
    const old = this.edges.get(id);
    this.edges.set(id, { id, from: f, to: t, label, style, look: this.normalizeLook({ ...old?.look || {}, ...look || {} }) });
    return { id };
  }
  group({ id: rawId, label, members: rawMembers, look }) {
    const id = slug(rawId || label);
    const members = rawMembers.map((m) => this.must(m, "a group member", this.activeDrawing));
    for (const m of members) {
      if (!this.components.has(m) && !this.items.has(m)) throw new Error(`"${m}" can't go in a group; only boxes and drawn items can.`);
    }
    for (const g of this.groups.values()) {
      if (g.id !== id) g.members = g.members.filter((m) => !members.includes(m));
    }
    const old = this.groups.get(id);
    this.groups.set(id, { id, label, members, look: this.normalizeLook({ ...old?.look || {}, ...look || {} }) });
    return { id };
  }
  annotate({ target: rawTarget, text: rawText, side }) {
    const target = this.must(rawTarget, "the thing the note is about", this.activeDrawing);
    const text = wrap(cleanText(rawText), 26);
    if (side) {
      const id2 = this.newId(`n-${target}`);
      this.items.set(id2, {
        id: id2,
        type: "sticky",
        text,
        look: {},
        place: { anchor: target, side },
        drawing: this.drawingOf(target) || this.activeDrawing
      });
      return { id: id2 };
    }
    let n = 1;
    while (this.notes.has(`n-${target}-${n}`)) n++;
    const id = `n-${target}-${n}`;
    this.notes.set(id, { id, target, text });
    return { id };
  }
  mark({ target: rawTarget, mark, color }) {
    const target = this.must(rawTarget, "the thing to mark", this.activeDrawing);
    if (mark === "clear") {
      for (const [k, m] of this.marks) if (m.target === target) this.marks.delete(k);
      return { id: null };
    }
    const id = `m-${target}-${mark}`;
    this.marks.set(id, { id, target, mark, color });
    return { id };
  }
  move({ id: rawId, relative_to, side = "below", gap, align }) {
    const id = this.must(rawId, "the thing to move", this.activeDrawing);
    const place = this.normPlace({ relative_to, side, gap, align }, this.drawingOf(id) || this.activeDrawing);
    if (!place) throw new Error("Missing relative_to target.");
    if (place.anchor === id) throw new Error("Can't place something relative to itself.");
    this.pinned.delete(id);
    if (this.components.has(id)) this.components.get(id).place = place;
    else if (this.items.has(id)) {
      const it2 = this.items.get(id);
      if (it2.type === "raw") it2.anchor = place.anchor;
      else it2.place = place;
    } else if (this.notes.has(id)) this.notes.get(id).place = place;
    else throw new Error(`"${id}" can't be moved; move the things it connects instead.`);
  }
  restyle(rawId, look) {
    const id = this.must(rawId, "the thing to style", this.activeDrawing);
    const target = this.components.get(id) || this.items.get(id) || this.edges.get(id) || this.groups.get(id) || this.notes.get(id);
    if (!target) return;
    target.look = this.normalizeLook({ ...target.look || {}, ...look });
    for (const k of Object.keys(target.look)) {
      if (target.look[k] === null) delete target.look[k];
    }
    if (look.layer) this.order.set(id, look.layer);
  }
  update({ id: rawId, label, kind, text, importance, icon, items, title }) {
    const id = this.resolve(rawId, this.activeDrawing);
    if (!id) {
      const d = this.resolveDrawing(rawId);
      if (d) {
        if (title || label) {
          d.title = cleanText(title || label);
          d.explicit = true;
        }
        return;
      }
      throw new Error(`Nothing on the board has id "${rawId}" (looking for anything). Call read_board to see the ids.`);
    }
    if (this.components.has(id)) {
      const c = this.components.get(id);
      if (importance && IMPORTANCE[importance]) c.importance = importance;
      if (kind && KINDS[kind]) c.kind = kind;
      if (label) c.label = wrap(cleanText(label), KINDS[c.kind].shape === "rectangle" ? 16 : 14);
      if (icon !== void 0) c.icon = iconFor(icon);
      return;
    }
    if (this.items.has(id)) {
      const it2 = this.items.get(id);
      if (text !== void 0 || label !== void 0) it2.text = cleanText(text ?? label);
      if (items !== void 0) it2.items = items.map((x) => cleanText(x));
      if (title !== void 0) it2.title = cleanText(title);
      if (icon !== void 0) it2.icon = iconFor(icon);
      return;
    }
    if (this.groups.has(id)) {
      if (label) this.groups.get(id).label = cleanText(label);
      return;
    }
    if (this.notes.has(id)) {
      if (text || label) this.notes.get(id).text = wrap(cleanText(text || label), 26);
      return;
    }
    if (this.edges.has(id)) {
      if (label !== void 0) this.edges.get(id).label = label;
      return;
    }
  }
  remove(id) {
    const sid = this.resolve(id, this.activeDrawing);
    if (!sid) {
      const d = this.resolveDrawing(id);
      if (d) {
        this.removeDrawing(d.id);
        return;
      }
      throw new Error(`Nothing on the board has id "${id}" (looking for the thing to erase). Call read_board to see the ids.`);
    }
    const dropRefs = (x) => {
      for (const [eid, e] of this.edges) if (e.from === x || e.to === x) this.edges.delete(eid);
      for (const [nid, n] of this.notes) if (n.target === x) this.notes.delete(nid);
      for (const [mid, m] of this.marks) if (m.target === x) this.marks.delete(mid);
      for (const g of this.groups.values()) g.members = g.members.filter((m) => m !== x);
      for (const [iid, it2] of [...this.items]) {
        if (it2.place?.anchor === x || it2.anchor === x) {
          if (it2.type === "sticky" && it2.place?.anchor === x) {
            this.items.delete(iid);
            dropRefs(iid);
          } else {
            delete it2.place;
            delete it2.anchor;
          }
        }
      }
      for (const c of this.components.values()) {
        if (c.near === x) c.near = void 0;
        if (c.place?.anchor === x) c.place = void 0;
      }
      this.pinned.delete(x);
      if (this.root === x) this.root = null;
      for (const d of this.drawings.values()) {
        if (d.root === x) d.root = null;
        if (d.lastAdded === x) d.lastAdded = null;
      }
      this.order.delete(x);
      this.highlights.delete(x);
    };
    if (this.components.has(sid)) {
      this.components.delete(sid);
      if (this.lastAdded === sid) this.lastAdded = null;
      for (const k of [...this.sides.keys()]) if (k.split("|").includes(sid)) this.sides.delete(k);
      dropRefs(sid);
      return;
    }
    if (this.items.has(sid)) {
      this.items.delete(sid);
      dropRefs(sid);
      return;
    }
    if (this.groups.has(sid)) {
      this.groups.delete(sid);
      for (const [mid, m] of this.marks) if (m.target === sid) this.marks.delete(mid);
      for (const [nid, n] of this.notes) if (n.target === sid) this.notes.delete(nid);
      return;
    }
    if (this.notes.has(sid)) {
      this.notes.delete(sid);
      dropRefs(sid);
      return;
    }
    if (this.edges.has(sid)) {
      this.edges.delete(sid);
      return;
    }
    if (this.marks.has(sid)) {
      this.marks.delete(sid);
      return;
    }
  }
  setLayout({ direction, root, reset_positions, drawing }) {
    const d = this.ensureDrawing(drawing);
    if (direction) d.direction = direction;
    if (root !== void 0) d.root = root ? this.must(root, "the root of the tree", d.id) : null;
    if (reset_positions) {
      for (const c of this.components.values()) {
        if ((c.drawing || this.activeDrawing) === d.id) {
          c.place = void 0;
          this.pinned.delete(c.id);
          for (const k of [...this.sides.keys()]) if (k.split("|").includes(c.id)) this.sides.delete(k);
        }
      }
      for (const it2 of this.items.values()) {
        if ((it2.drawing || this.activeDrawing) === d.id) this.pinned.delete(it2.id);
      }
    }
    if (d.id === this.activeDrawing) {
      this.direction = d.direction;
      this.root = d.root;
    }
  }
  // ---- sizes ---------------------------------------------------------------
  componentLabel(c) {
    return c.icon ? `${c.icon}
${c.label}` : c.label;
  }
  componentSize(c) {
    return sizeFor(this.componentLabel(c), c.kind, c.importance);
  }
  itemText(it2) {
    const f = resolveFontSize(it2.look?.font_size, it2.look?.font_size_px || 20);
    switch (it2.type) {
      case "text":
        return wrap(it2.text || "", f >= 28 ? 28 : 40);
      case "list": {
        const lines = (it2.items || []).map((x) => wrap(`\u2022 ${x}`, 36));
        return [it2.title ? wrap(it2.title, 36) : null, ...lines].filter((x) => x != null).join("\n");
      }
      case "sticky":
        return wrap(it2.text || "", 26);
      case "icon":
        return it2.text ? `${it2.icon || ""}
${wrap(it2.text, 14)}` : it2.icon || "";
      case "rectangle":
      case "ellipse":
      case "diamond": {
        const label = wrap(it2.text || "", it2.type === "rectangle" ? 18 : 14);
        return it2.icon ? `${it2.icon}
${label}` : label;
      }
      default:
        return it2.text || "";
    }
  }
  itemSize(it2) {
    const f = resolveFontSize(it2.look?.font_size, 20);
    const t = this.itemText(it2);
    switch (it2.type) {
      case "text":
      case "list":
        return textSize(t, f);
      case "icon": {
        const s = it2.text ? textSize(t, f) : { w: 0, h: 0 };
        return { w: Math.max(56, s.w), h: Math.max(56, s.h + 30) };
      }
      case "sticky": {
        const s = textSize(t, resolveFontSize(it2.look?.font_size, 16));
        return { w: Math.max(150, s.w + 24), h: s.h + 24 };
      }
      case "rectangle":
      case "ellipse":
      case "diamond": {
        const fsKey = typeof it2.look?.font_size === "string" ? it2.look.font_size : void 0;
        const imp = fsKey && fsKey in sizeImportance ? sizeImportance[fsKey] : "normal";
        const s = sizeFor(t || " ", shapeKind[it2.type], imp);
        return { w: it2.width || s.w, h: it2.height || s.h };
      }
      case "line":
      case "arrow":
      case "freedraw": {
        const pts = it2.points || [[0, 0]];
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        return { w: Math.max(1, Math.max(...xs) - Math.min(...xs)), h: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
      }
      case "image": {
        const aspect = it2.aspect || 1;
        const w = it2.width || (it2.height ? it2.height * aspect : 220);
        return { w: Math.round(w), h: Math.round(it2.height || w / aspect) };
      }
      case "raw": {
        let x2 = 1;
        let y2 = 1;
        for (const e of it2.elements || []) {
          x2 = Math.max(x2, (e.x || 0) + (e.width || 100));
          y2 = Math.max(y2, (e.y || 0) + (e.height || 30));
        }
        return { w: x2, h: y2 };
      }
    }
    return { w: 100, h: 40 };
  }
  // ---- layout ------------------------------------------------------------
  // The hub of the drawing: boxes marked core, or else the one box clearly
  // more connected than any other.
  coreIds(comps = [...this.components.values()], edges = [...this.edges.values()]) {
    const compIds = new Set(comps.map((c) => c.id));
    const explicit = comps.filter((c) => c.importance === "core").map((c) => c.id);
    if (explicit.length) return explicit;
    const deg = /* @__PURE__ */ new Map();
    for (const e of edges) {
      if (!compIds.has(e.from) || !compIds.has(e.to)) continue;
      for (const n of [e.from, e.to]) deg.set(n, (deg.get(n) || 0) + 1);
    }
    const ranked = [...deg].sort((a, b) => b[1] - a[1]);
    if (ranked.length && ranked[0][1] >= 3 && (ranked.length < 2 || ranked[0][1] > ranked[1][1])) return [ranked[0][0]];
    return [];
  }
  // Decide, once and for all, which side of each hub its leaf boxes sit on,
  // so the hub ends up in the middle with its helpers around it instead of at
  // one end of a long row. Decisions stick, so the drawing stays put as it
  // grows. `links` are the layout edges as [from, to] node ids.
  hubFlips(links, cores) {
    const flips = /* @__PURE__ */ new Set();
    const nbrs = /* @__PURE__ */ new Map();
    for (const [a, b] of links) {
      if (a === b) continue;
      if (!nbrs.has(a)) nbrs.set(a, /* @__PURE__ */ new Set());
      if (!nbrs.has(b)) nbrs.set(b, /* @__PURE__ */ new Set());
      nbrs.get(a).add(b);
      nbrs.get(b).add(a);
    }
    const pair = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
    for (const c of cores) {
      const around = [...nbrs.get(c) || []];
      const natural = (n) => {
        let out = 0;
        let inn = 0;
        for (const [a, b] of links) {
          if (a === c && b === n) out++;
          if (a === n && b === c) inn++;
        }
        return out >= inn ? "out" : "in";
      };
      const sideOf = (n) => {
        const s = natural(n);
        return this.sides.get(`${c}|${n}`) === "flip" ? s === "out" ? "in" : "out" : s;
      };
      for (const n of around) {
        const key = `${c}|${n}`;
        if (this.sides.has(key)) continue;
        if ((nbrs.get(n)?.size ?? 0) !== 1) continue;
        let out = 0;
        let inn = 0;
        for (const m of around) {
          if (m === n) continue;
          const counted = this.sides.has(`${c}|${m}`) || (nbrs.get(m)?.size ?? 0) > 1;
          if (counted) sideOf(m) === "out" ? out++ : inn++;
        }
        const s = natural(n);
        const same = s === "out" ? out : inn;
        const other = s === "out" ? inn : out;
        this.sides.set(key, same - other >= 3 ? "flip" : "keep");
      }
      for (const n of around) {
        if (this.sides.get(`${c}|${n}`) !== "flip") continue;
        const branch = /* @__PURE__ */ new Set([n]);
        const queue = [n];
        let tied = false;
        while (queue.length && !tied) {
          const x = queue.shift();
          for (const y of nbrs.get(x) || []) {
            if (y === c) {
              if (x !== n) tied = true;
              continue;
            }
            if (!branch.has(y)) {
              branch.add(y);
              queue.push(y);
            }
          }
        }
        if (tied || branch.size > 12) continue;
        flips.add(pair(c, n));
        for (const [a, b] of links) if (branch.has(a) && branch.has(b)) flips.add(pair(a, b));
      }
    }
    return flips;
  }
  // A tidy tree: each parent centred over its children, every level on its
  // own row, children evenly spaced, elbow connectors between levels. Works
  // in all four directions. Fills in the graph's node positions and edge
  // routes the same way dagre would.
  treeLayout(g, {
    direction,
    root,
    links,
    reversed,
    blocks,
    sizes,
    routed,
    nodeOf: nodeOfEnd,
    edges
  }) {
    const vertical = direction === "TB" || direction === "BT";
    const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
    const dims = (n) => {
      const b = blocks.get(n);
      const s = sizes.get(n);
      const bw = b ? b.w : s.w;
      const bh = b ? b.h : s.h;
      const ax = b ? b.ox + s.w / 2 : bw / 2;
      const ay = b ? b.oy + s.h / 2 : bh / 2;
      return vertical ? { cross: bw, flow: bh, a: ax, boxStart: b ? b.oy : 0, boxEnd: b ? b.oy + s.h : bh } : { cross: bh, flow: bw, a: ay, boxStart: b ? b.ox : 0, boxEnd: b ? b.ox + s.w : bw };
    };
    const kids = new Map(nodes.map((n) => [n, []]));
    const parent = /* @__PURE__ */ new Map();
    const treeEdges = /* @__PURE__ */ new Set();
    const seen = /* @__PURE__ */ new Set([root]);
    const queue = [root];
    while (queue.length) {
      const x = queue.shift();
      for (const [a, b] of links) {
        const [v, w] = reversed(a, b) ? [b, a] : [a, b];
        if (v === x && !seen.has(w) && kids.has(w)) {
          seen.add(w);
          parent.set(w, x);
          kids.get(x).push(w);
          queue.push(w);
          treeEdges.add(`${v}>${w}`);
        }
      }
    }
    const roots = [root];
    const pointedAt = new Set(links.map(([a, b]) => reversed(a, b) ? a : b));
    const unseen = () => nodes.filter((n) => !seen.has(n));
    while (unseen().length) {
      const r = unseen().find((n) => !pointedAt.has(n)) || unseen()[0];
      roots.push(r);
      const q2 = [r];
      seen.add(r);
      while (q2.length) {
        const x = q2.shift();
        for (const [a, b] of links) {
          const [v, w] = reversed(a, b) ? [b, a] : [a, b];
          if (v === x && !seen.has(w) && kids.has(w)) {
            seen.add(w);
            parent.set(w, x);
            kids.get(x).push(w);
            q2.push(w);
            treeEdges.add(`${v}>${w}`);
          }
        }
      }
    }
    const depth = /* @__PURE__ */ new Map();
    const setDepth = (n, d) => {
      depth.set(n, d);
      for (const k of kids.get(n) || []) setDepth(k, d + 1);
    };
    for (const r of roots) setDepth(r, 0);
    const labelled = /* @__PURE__ */ new Set();
    for (const e of edges) {
      if (e.label) {
        labelled.add(`${e.from}|${e.to}`);
        labelled.add(`${e.to}|${e.from}`);
      }
    }
    const rowFlow = [];
    for (const n of nodes) {
      const d = depth.get(n) || 0;
      rowFlow[d] = Math.max(rowFlow[d] || 0, dims(n).flow);
    }
    const gapAfter = (d) => {
      const hasLabel = nodes.some((n) => depth.get(n) === d + 1 && parent.has(n) && labelled.has(`${parent.get(n)}|${n}`));
      return hasLabel ? 150 : 110;
    };
    const rowStart = [0];
    for (let d = 1; d < rowFlow.length; d++) rowStart[d] = rowStart[d - 1] + (rowFlow[d - 1] || 0) + gapAfter(d - 1);
    const sep = 90;
    const gapBetween = (a, b) => {
      let gGap = sep;
      for (const e of edges) {
        const ends = [nodeOfEnd(e.from), nodeOfEnd(e.to)];
        const fl = formatEdgeLabel(e.label);
        if (fl && ends.includes(a) && ends.includes(b)) gGap = Math.max(gGap, edgeLabelSize(fl).w + 70);
      }
      return gGap;
    };
    const ext = /* @__PURE__ */ new Map();
    const measure = (n) => {
      const dm = dims(n);
      const ks = kids.get(n) || [];
      const offs = /* @__PURE__ */ new Map();
      let L = dm.a;
      let R = dm.cross - dm.a;
      if (ks.length) {
        ks.forEach(measure);
        let pos = 0;
        const centres = [];
        ks.forEach((k, i) => {
          if (i > 0) pos += ext.get(ks[i - 1]).R + gapBetween(ks[i - 1], k) + ext.get(k).L;
          centres.push(pos);
        });
        const mid = (centres[0] + centres[centres.length - 1]) / 2;
        ks.forEach((k, i) => {
          const o = centres[i] - mid;
          offs.set(k, o);
          L = Math.max(L, -o + ext.get(k).L);
          R = Math.max(R, o + ext.get(k).R);
        });
      }
      ext.set(n, { L, R, offs });
    };
    const centre = /* @__PURE__ */ new Map();
    const assign = (n, c) => {
      centre.set(n, c);
      for (const [k, o] of ext.get(n).offs) assign(k, c + o);
    };
    let cursor = 0;
    for (const r of roots) {
      measure(r);
      const e = ext.get(r);
      assign(r, cursor + e.L);
      cursor += e.L + e.R + sep * 2;
    }
    const sign = direction === "BT" || direction === "RL" ? -1 : 1;
    const toXY = (cross, flow) => vertical ? { x: cross, y: sign * flow } : { x: sign * flow, y: cross };
    for (const n of nodes) {
      const dm = dims(n);
      const d = depth.get(n) || 0;
      const crossStart = centre.get(n) - dm.a;
      const flowStart = sign > 0 ? rowStart[d] : rowStart[d] + dm.flow;
      const c = toXY(crossStart + dm.cross / 2, sign > 0 ? flowStart + dm.flow / 2 : flowStart - dm.flow / 2);
      const node = g.node(n);
      node.x = c.x;
      node.y = c.y;
    }
    routed.clear();
    for (const e of g.edges()) {
      const v = e.v;
      const w = e.w;
      if (!treeEdges.has(`${v}>${w}`) || e.name?.startsWith("near-") || !e.name) continue;
      const dv = dims(v);
      const dw = dims(w);
      const dvDepth = depth.get(v) || 0;
      const dwDepth = depth.get(w) || 0;
      const pv = rowStart[dvDepth] + dv.boxEnd;
      const cw = rowStart[dwDepth] + dw.boxStart;
      const mid = rowStart[dwDepth] - gapAfter(dvDepth) / 2;
      const a = centre.get(v);
      const b = centre.get(w);
      const label = formatEdgeLabel(this.edges.get(e.name)?.label);
      const lp = toXY(b, label ? (mid + cw) / 2 + 6 : (mid + cw) / 2);
      const pts = [toXY(a, pv), toXY(a, mid), toXY(b, mid), lp, toXY(b, cw)].filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1);
      const ge2 = g.edge(e);
      ge2.points = pts;
      ge2.elbow = true;
      if (label) {
        ge2.x = lp.x;
        ge2.y = lp.y;
      } else {
        delete ge2.x;
        delete ge2.y;
      }
      routed.set(e.name, [v, w]);
    }
  }
  effectiveViewport() {
    if (this.viewport && Number.isFinite(this.viewport.width) && Number.isFinite(this.viewport.height) && this.viewport.width >= 300 && this.viewport.height >= 200) {
      return {
        width: Math.round(this.viewport.width),
        height: Math.round(this.viewport.height),
        zoom: Number.isFinite(this.viewport.zoom) ? this.viewport.zoom : null,
        known: true
      };
    }
    return { width: 1100, height: 720, zoom: null, known: false };
  }
  viewportReport(drawingId) {
    const L = this.lastLayout || this.layout();
    const targetId = drawingId || this.activeDrawing;
    const d = L.drawings.find((x) => x.id === targetId) || L.drawings[0];
    if (!d || d.elementCount === 0) return null;
    const vp = this.effectiveViewport();
    const usableW = Math.max(320, vp.width - 72);
    const usableH = Math.max(240, vp.height - 124);
    const fitZoom = Math.min(1, usableW / Math.max(1, d.w), usableH / Math.max(1, d.h));
    const crowded = fitZoom < 0.78;
    const tooWide = d.w > usableW / 0.78 && d.w > d.h * 1.6;
    const tooTall = d.h > usableH / 0.78 && d.h >= d.w * 0.9;
    return {
      drawingId: d.id,
      drawingW: Math.round(d.w),
      drawingH: Math.round(d.h),
      viewportW: vp.width,
      viewportH: vp.height,
      viewportKnown: vp.known,
      currentZoom: vp.zoom,
      fitZoom,
      crowded,
      tooWide,
      tooTall,
      elementCount: d.elementCount
    };
  }
  // Fold overly wide horizontal chains (LR/RL) into serpentine snake rows so
  // they stay readable inside the user's browser viewport without shrinking
  // into tiny pixels.
  foldHorizontalLayout(g, {
    dir,
    drawingEdges,
    drawingGroups,
    routed
  }) {
    const nodes = g.nodes().filter((n) => !n.startsWith("grp:"));
    if (nodes.length < 4) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of nodes) {
      const n = g.node(id);
      minX = Math.min(minX, n.x - n.width / 2);
      maxX = Math.max(maxX, n.x + n.width / 2);
      minY = Math.min(minY, n.y - n.height / 2);
      maxY = Math.max(maxY, n.y + n.height / 2);
    }
    const layoutW = maxX - minX;
    const layoutH = maxY - minY;
    const vp = this.effectiveViewport();
    const usableW = Math.max(420, vp.width - 120);
    const usableH = Math.max(280, vp.height - 140);
    const maxRowW = Math.round(usableW / 0.82);
    const unfoldedFit = Math.min(1, usableW / Math.max(1, layoutW), usableH / Math.max(1, layoutH));
    if (layoutW <= maxRowW * 1.04 || layoutW / Math.max(1, layoutH) < 1.65) return;
    const sorted = [...nodes].sort(
      (a, b) => dir === "RL" ? g.node(b).x - g.node(a).x : g.node(a).x - g.node(b).x
    );
    const cols = [];
    for (const id of sorted) {
      const n = g.node(id);
      const nx1 = n.x - n.width / 2;
      const nx2 = n.x + n.width / 2;
      const ny1 = n.y - n.height / 2;
      const ny2 = n.y + n.height / 2;
      const last = cols[cols.length - 1];
      if (last && nx1 <= last.maxX + 8 && nx2 >= last.minX - 8) {
        last.nodes.push(id);
        last.minX = Math.min(last.minX, nx1);
        last.maxX = Math.max(last.maxX, nx2);
        last.minY = Math.min(last.minY, ny1);
        last.maxY = Math.max(last.maxY, ny2);
        last.cx = (last.minX + last.maxX) / 2;
      } else {
        cols.push({ nodes: [id], minX: nx1, maxX: nx2, minY: ny1, maxY: ny2, cx: (nx1 + nx2) / 2 });
      }
    }
    if (cols.length < 4) return;
    const colOf = /* @__PURE__ */ new Map();
    cols.forEach((col, ci) => {
      for (const id of col.nodes) colOf.set(id, ci);
    });
    const nodeSet = new Set(nodes);
    const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
    const validCut = (k) => {
      for (const grp of drawingGroups) {
        const ms = grp.members.filter((m) => colOf.has(m));
        if (ms.length < 2) continue;
        const hasLeft = ms.some((m) => colOf.get(m) < k);
        const hasRight = ms.some((m) => colOf.get(m) >= k);
        if (hasLeft && hasRight) return false;
      }
      const pairs = /* @__PURE__ */ new Set();
      for (const [u, v] of routed.values()) {
        if (!nodeSet.has(u) || !nodeSet.has(v)) continue;
        const cu = colOf.get(u);
        const cv = colOf.get(v);
        if (cu === void 0 || cv === void 0) continue;
        if (Math.min(cu, cv) < k && Math.max(cu, cv) >= k) {
          if (Math.abs(cu - cv) !== 1) return false;
          pairs.add(pairKey(u, v));
        }
      }
      return pairs.size <= 2;
    };
    const rows = [];
    let start = 0;
    while (start < cols.length) {
      if (rows.length >= 3) {
        const last = [];
        for (let i = start; i < cols.length; i++) last.push(i);
        rows.push(last);
        break;
      }
      let end = start;
      let spanMinX = cols[start].minX;
      let spanMaxX = cols[start].maxX;
      let splitAt = null;
      while (end + 1 < cols.length) {
        const nextCol = cols[end + 1];
        const nextMinX = Math.min(spanMinX, nextCol.minX);
        const nextMaxX = Math.max(spanMaxX, nextCol.maxX);
        if (nextMaxX - nextMinX > maxRowW) {
          let kFound = null;
          for (let k = end + 1; k >= start + 1; k--) {
            if (validCut(k)) {
              kFound = k;
              break;
            }
          }
          if (kFound === null) {
            for (let k = end + 2; k < cols.length; k++) {
              if (validCut(k)) {
                kFound = k;
                break;
              }
            }
          }
          splitAt = kFound;
          break;
        }
        end++;
        spanMinX = nextMinX;
        spanMaxX = nextMaxX;
      }
      if (splitAt === null) {
        const rest = [];
        for (let i = start; i < cols.length; i++) rest.push(i);
        rows.push(rest);
        break;
      }
      const row = [];
      for (let i = start; i < splitAt; i++) row.push(i);
      rows.push(row);
      start = splitAt;
    }
    if (rows.length < 2) return;
    const edgeById = new Map(drawingEdges.map((e) => [e.id, e]));
    const rowOf = /* @__PURE__ */ new Map();
    rows.forEach((rowCols, r) => {
      for (const ci of rowCols) {
        for (const id of cols[ci].nodes) rowOf.set(id, r);
      }
    });
    const rowTransforms = [];
    const tentative = /* @__PURE__ */ new Map();
    let cursorY = 0;
    let prevExitX = null;
    for (let r = 0; r < rows.length; r++) {
      const rowCols = rows[r];
      const origMinX = Math.min(...rowCols.map((ci) => cols[ci].minX));
      const origMaxX = Math.max(...rowCols.map((ci) => cols[ci].maxX));
      const origMinY = Math.min(...rowCols.map((ci) => cols[ci].minY));
      const origMaxY = Math.max(...rowCols.map((ci) => cols[ci].maxY));
      const rowH = origMaxY - origMinY;
      const mirror = r % 2 === 1;
      const rawX = (x) => mirror ? origMinX + origMaxX - x : x;
      const shiftX = r === 0 ? -origMinX : prevExitX - rawX(cols[rowCols[0]].cx);
      const mapX = (x) => rawX(x) + shiftX;
      const mapY = (y) => y - origMinY + cursorY;
      prevExitX = mapX(cols[rowCols[rowCols.length - 1]].cx);
      rowTransforms.push({ mapX, mapY });
      const rowNodeIds = /* @__PURE__ */ new Set();
      for (const ci of rowCols) {
        for (const id of cols[ci].nodes) {
          rowNodeIds.add(id);
          const gn2 = g.node(id);
          tentative.set(id, { x: mapX(gn2.x), y: mapY(gn2.y), w: gn2.width, h: gn2.height });
        }
      }
      if (r < rows.length - 1) {
        const nextRowNodeIds = /* @__PURE__ */ new Set();
        for (const ci of rows[r + 1]) {
          for (const id of cols[ci].nodes) nextRowNodeIds.add(id);
        }
        let hasLabel = false;
        let maxLabelH = 0;
        for (const [eid, [u, v]] of routed) {
          const inCurrAndNext = rowNodeIds.has(u) && nextRowNodeIds.has(v) || rowNodeIds.has(v) && nextRowNodeIds.has(u);
          if (!inCurrAndNext) continue;
          const lbl = formatEdgeLabel(edgeById.get(eid)?.label);
          if (lbl) {
            hasLabel = true;
            maxLabelH = Math.max(maxLabelH, edgeLabelSize(lbl).h);
          }
        }
        const hasGroup = drawingGroups.some(
          (grp) => grp.members.some((m) => rowNodeIds.has(m) || nextRowNodeIds.has(m))
        );
        const rowGap = (hasLabel ? Math.max(108, maxLabelH + 74) : 78) + (hasGroup ? 36 : 0);
        cursorY += rowH + rowGap;
      }
    }
    let fMinX = Infinity;
    let fMinY = Infinity;
    let fMaxX = -Infinity;
    let fMaxY = -Infinity;
    for (const rect of tentative.values()) {
      fMinX = Math.min(fMinX, rect.x - rect.w / 2);
      fMaxX = Math.max(fMaxX, rect.x + rect.w / 2);
      fMinY = Math.min(fMinY, rect.y - rect.h / 2);
      fMaxY = Math.max(fMaxY, rect.y + rect.h / 2);
    }
    const fW = fMaxX - fMinX;
    const fH = fMaxY - fMinY;
    const foldedFit = Math.min(1, usableW / Math.max(1, fW), usableH / Math.max(1, fH));
    if (foldedFit <= unfoldedFit + 0.05) return;
    for (const [id, pos] of tentative) {
      const gn2 = g.node(id);
      gn2.x = pos.x;
      gn2.y = pos.y;
    }
    const turnGroups = /* @__PURE__ */ new Map();
    for (const [eid, [v, w]] of routed) {
      const rv = rowOf.get(v);
      const rw = rowOf.get(w);
      if (rv === void 0 || rw === void 0) continue;
      const ge2 = g.edge({ v, w, name: eid });
      if (!ge2) continue;
      if (rv === rw) {
        const { mapX, mapY } = rowTransforms[rv];
        if (ge2.points) {
          ge2.points = ge2.points.map((p) => ({ x: mapX(p.x), y: mapY(p.y) }));
        }
        if (ge2.x != null && ge2.y != null) {
          ge2.x = mapX(ge2.x);
          ge2.y = mapY(ge2.y);
        }
      } else {
        const key = pairKey(v, w);
        if (!turnGroups.has(key)) turnGroups.set(key, []);
        turnGroups.get(key).push({ eid, v, w });
      }
    }
    for (const group of turnGroups.values()) {
      const count = group.length;
      group.forEach(({ eid, v, w }, idx) => {
        const ge2 = g.edge({ v, w, name: eid });
        if (!ge2) return;
        const rv = rowOf.get(v);
        const rw = rowOf.get(w);
        const topNode = rv < rw ? v : w;
        const botNode = topNode === v ? w : v;
        const tN = g.node(topNode);
        const bN = g.node(botNode);
        const offset = (idx - (count - 1) / 2) * 36;
        const tBottom = tN.y + tN.height / 2;
        const bTop = bN.y - bN.height / 2;
        const midY = (tBottom + bTop) / 2;
        const tx = tN.x + offset;
        const bx = bN.x + offset;
        const rawPts = Math.abs(tx - bx) <= 2 ? [{ x: tx, y: tBottom }, { x: tx, y: midY }, { x: bx, y: bTop }] : [{ x: tx, y: tBottom }, { x: tx, y: midY }, { x: (tx + bx) / 2, y: midY }, { x: bx, y: midY }, { x: bx, y: bTop }];
        const pts = rawPts.filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1);
        if (pts.length < 2) pts.push({ x: bx, y: bTop });
        ge2.points = pts;
        ge2.elbow = true;
        const lbl = formatEdgeLabel(edgeById.get(eid)?.label);
        if (lbl) {
          ge2.x = (tx + bx) / 2;
          ge2.y = midY;
        } else {
          delete ge2.x;
          delete ge2.y;
        }
      });
    }
  }
  layoutDrawing({
    drawing,
    comps,
    items,
    edges: drawingEdges,
    groups: drawingGroups,
    notes: drawingNotes
  }) {
    const dir = drawing.direction || "LR";
    const attachSides = /* @__PURE__ */ new Set(["below", "above", "left", "right"]);
    const compIds = new Set(comps.map((c) => c.id));
    const itemIds = new Set(items.map((it2) => it2.id));
    const groupIds = new Set(drawingGroups.map((g2) => g2.id));
    const noteIds = new Set(drawingNotes.map((n) => n.id));
    const edgeById = new Map(drawingEdges.map((e) => [e.id, e]));
    const inDrawing = (id) => compIds.has(id) || itemIds.has(id) || groupIds.has(id) || noteIds.has(id) || edgeById.has(id);
    const attachedTo = (it2) => it2.type !== "raw" && it2.place && attachSides.has(it2.place.side) && compIds.has(it2.place.anchor) && !this.pinned.has(it2.id) ? it2.place.anchor : null;
    const freeItem = (it2) => it2.type !== "raw" && !this.pinned.has(it2.id) && (!it2.place || it2.place.side === "inside" && groupIds.has(it2.place.anchor));
    const movedComp = (c) => Boolean(c.place && inDrawing(c.place.anchor) && c.place.anchor !== c.id);
    const sizes = /* @__PURE__ */ new Map();
    for (const c of comps) sizes.set(c.id, this.componentSize(c));
    for (const it2 of items) sizes.set(it2.id, this.itemSize(it2));
    const nodeOf = (id) => {
      if (compIds.has(id)) return movedComp(this.components.get(id)) ? null : id;
      const it2 = this.items.get(id);
      if (!it2 || !itemIds.has(id)) return null;
      if (freeItem(it2)) return id;
      const a = attachedTo(it2);
      if (a && !movedComp(this.components.get(a))) return a;
      return null;
    };
    const cores = new Set(this.coreIds(comps, drawingEdges));
    const links = [];
    for (const e of drawingEdges) {
      const a = nodeOf(e.from);
      const b = nodeOf(e.to);
      if (!a || !b || a === b) continue;
      links.push([a, b]);
    }
    const pairKey = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
    const depth = /* @__PURE__ */ new Map();
    const root = drawing.root ? nodeOf(drawing.root) : null;
    if (root) {
      depth.set(root, 0);
      const queue = [root];
      while (queue.length) {
        const x = queue.shift();
        for (const [a, b] of links) {
          const y = a === x ? b : b === x ? a : null;
          if (y && !depth.has(y)) {
            depth.set(y, depth.get(x) + 1);
            queue.push(y);
          }
        }
      }
    }
    const flowMode = !root && (dir === "LR" || dir === "RL");
    const flips = flowMode ? this.hubFlips(links, cores) : /* @__PURE__ */ new Set();
    const reversed = (a, b) => root && depth.has(a) && depth.has(b) ? depth.get(a) > depth.get(b) : flips.has(pairKey(a, b));
    const busy = /* @__PURE__ */ new Map();
    for (const [a, b] of links) {
      const [v, w] = reversed(a, b) ? [b, a] : [a, b];
      if (!busy.has(v)) busy.set(v, /* @__PURE__ */ new Set());
      if (!busy.has(w)) busy.set(w, /* @__PURE__ */ new Set());
      busy.get(v).add("out");
      busy.get(w).add("in");
    }
    const vertical = dir === "TB" || dir === "BT";
    const flowSide = {
      LR: { in: "left", out: "right" },
      RL: { in: "right", out: "left" },
      TB: { in: "above", out: "below" },
      BT: { in: "below", out: "above" }
    };
    const crossSide = vertical ? "right" : "below";
    const sideFor = (compId, side) => {
      const b = busy.get(compId);
      const fs5 = flowSide[dir];
      if (b && (side === fs5.in && b.has("in") || side === fs5.out && b.has("out"))) return crossSide;
      return side;
    };
    const blocks = /* @__PURE__ */ new Map();
    for (const c of comps) {
      const { w, h } = sizes.get(c.id);
      const parts = /* @__PURE__ */ new Map();
      let minX = 0;
      let minY = 0;
      let maxX = w;
      let maxY = h;
      const stack = { below: h, above: 0, right: w, left: 0 };
      for (const it2 of items) {
        if (attachedTo(it2) !== c.id || !it2.place) continue;
        const s = sizes.get(it2.id);
        const gap = it2.place.gap ?? 24;
        const al = it2.place.align;
        const side = sideFor(c.id, it2.place.side);
        const alongX = al === "start" ? 0 : al === "end" ? w - s.w : (w - s.w) / 2;
        const alongY = al === "start" ? 0 : al === "end" ? h - s.h : (h - s.h) / 2;
        let rx;
        let ry;
        if (side === "below") {
          rx = alongX;
          ry = stack.below + gap;
          stack.below = ry + s.h;
        } else if (side === "above") {
          rx = alongX;
          ry = stack.above - gap - s.h;
          stack.above = ry;
        } else if (side === "right") {
          rx = stack.right + gap;
          ry = vertical ? 0 : alongY;
          stack.right = rx + s.w;
        } else {
          rx = stack.left - gap - s.w;
          ry = vertical ? 0 : alongY;
          stack.left = rx;
        }
        parts.set(it2.id, { rx: Math.round(rx), ry: Math.round(ry) });
        minX = Math.min(minX, rx);
        minY = Math.min(minY, ry);
        maxX = Math.max(maxX, rx + s.w);
        maxY = Math.max(maxY, ry + s.h);
      }
      if (!root && vertical) {
        const e = Math.max(-minX, maxX - w);
        minX = -e;
        maxX = w + e;
      } else if (!root) {
        const e = Math.max(-minY, maxY - h);
        minY = -e;
        maxY = h + e;
      }
      blocks.set(c.id, { w: maxX - minX, h: maxY - minY, ox: -minX, oy: -minY, parts });
    }
    const g = new $o.graphlib.Graph({ compound: true, multigraph: true });
    g.setGraph({ rankdir: dir, nodesep: 68, edgesep: 32, ranksep: 72, marginx: 24, marginy: 24 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const c of comps) if (!movedComp(c)) g.setNode(c.id, { width: blocks.get(c.id).w, height: blocks.get(c.id).h });
    for (const it2 of items) if (freeItem(it2)) g.setNode(it2.id, { width: sizes.get(it2.id).w, height: sizes.get(it2.id).h });
    for (const grp of drawingGroups) {
      const ms = grp.members.filter((m) => g.hasNode(m));
      if (!ms.length) continue;
      g.setNode(`grp:${grp.id}`, { label: grp.label, paddingTop: 56, paddingLeft: 36, paddingRight: 36, paddingBottom: 36 });
      for (const m of ms) g.setParent(m, `grp:${grp.id}`);
    }
    for (const it2 of items) {
      if (freeItem(it2) && it2.place?.side === "inside" && g.hasNode(`grp:${it2.place.anchor}`)) g.setParent(it2.id, `grp:${it2.place.anchor}`);
    }
    const routed = /* @__PURE__ */ new Map();
    for (const e of drawingEdges) {
      const a = nodeOf(e.from);
      const b = nodeOf(e.to);
      if (!a || !b || a === b) continue;
      const rev = reversed(a, b);
      const { w, h } = edgeLabelSize(formatEdgeLabel(e.label));
      const weight = cores.has(a) || cores.has(b) ? 3 : 2;
      const [v, wv] = rev ? [b, a] : [a, b];
      g.setEdge(v, wv, { weight, minlen: 1, width: w, height: h, labelpos: "c" }, e.id);
      routed.set(e.id, [v, wv]);
    }
    const connected = /* @__PURE__ */ new Set();
    for (const [a, b] of links) {
      connected.add(a);
      connected.add(b);
    }
    for (const x of [...comps, ...items]) {
      if (!g.hasNode(x.id) || connected.has(x.id) || !x.near) continue;
      const n = nodeOf(x.near);
      if (n && n !== x.id && g.hasNode(n)) g.setEdge(n, x.id, { weight: 1, minlen: 1 }, `near-${x.id}`);
    }
    if (root) this.treeLayout(g, { direction: dir, root, links, reversed, blocks, sizes, routed, nodeOf, edges: drawingEdges });
    else if (g.nodeCount() > 0) {
      $o.layout(g);
      const hasCustomPlaced = comps.some((c) => movedComp(c) || this.pinned.has(c.id)) || items.some((it2) => freeItem(it2) && this.pinned.has(it2.id));
      if (!hasCustomPlaced && (dir === "LR" || dir === "RL")) {
        this.foldHorizontalLayout(g, { dir, drawingEdges, drawingGroups, routed });
      }
    }
    const rects = /* @__PURE__ */ new Map();
    const blockRects = /* @__PURE__ */ new Map();
    const placeBlock = (c, bx, by) => {
      const b = blocks.get(c.id);
      const { w, h } = sizes.get(c.id);
      const cx = bx + b.ox;
      const cy = by + b.oy;
      rects.set(c.id, { x: Math.round(cx), y: Math.round(cy), w, h });
      blockRects.set(c.id, { x: Math.round(bx), y: Math.round(by), w: b.w, h: b.h });
      for (const [iid, p] of b.parts) {
        const s = sizes.get(iid);
        rects.set(iid, { x: Math.round(cx + p.rx), y: Math.round(cy + p.ry), w: s.w, h: s.h });
      }
    };
    for (const c of comps) {
      if (!g.hasNode(c.id)) continue;
      const n = g.node(c.id);
      placeBlock(c, n.x - n.width / 2, n.y - n.height / 2);
    }
    for (const it2 of items) {
      if (!g.hasNode(it2.id)) continue;
      const n = g.node(it2.id);
      rects.set(it2.id, { x: Math.round(n.x - n.width / 2), y: Math.round(n.y - n.height / 2), w: Math.round(n.width), h: Math.round(n.height) });
    }
    for (const c of comps) {
      const pin = this.pinned.get(c.id);
      const r = rects.get(c.id);
      if (!pin || !r) continue;
      const dx = pin.x - r.x;
      const dy = pin.y - r.y;
      const b = blockRects.get(c.id);
      placeBlock(c, b.x + dx, b.y + dy);
    }
    const edgeRoutes = /* @__PURE__ */ new Map();
    for (const e of drawingEdges) {
      const r = routed.get(e.id);
      if (!r || this.pinned.has(e.from) || this.pinned.has(e.to)) continue;
      const ge2 = g.edge({ v: r[0], w: r[1], name: e.id });
      if (!ge2?.points) continue;
      let pts = ge2.points.map((p) => [Math.round(p.x), Math.round(p.y)]);
      const na = g.node(nodeOf(e.from));
      const d0 = Math.hypot(pts[0][0] - na.x, pts[0][1] - na.y);
      const d1 = Math.hypot(pts[pts.length - 1][0] - na.x, pts[pts.length - 1][1] - na.y);
      if (d1 < d0) pts.reverse();
      const formattedLbl = formatEdgeLabel(e.label);
      const label = formattedLbl && ge2.x != null && ge2.y != null ? { x: Math.round(ge2.x), y: Math.round(ge2.y) } : null;
      pts = centerOn(pts, label);
      edgeRoutes.set(e.id, { pts, label, elbow: !!ge2.elbow });
    }
    const obstacles = (self) => [...rects].filter(([id]) => id !== self).map(([, r]) => r);
    const pending = [];
    for (const c of comps) if (movedComp(c)) pending.push({ kind: "comp", x: c });
    for (const it2 of items) if (!rects.has(it2.id) && it2.type !== "raw") pending.push({ kind: "item", x: it2 });
    const frameRect = (gid) => {
      const grp = this.groups.get(gid);
      if (!grp || !groupIds.has(gid)) return null;
      const ms = grp.members.map((m) => blockRects.get(m) || rects.get(m)).filter((m) => Boolean(m));
      if (!ms.length) return null;
      const x1 = Math.min(...ms.map((m) => m.x)) - 32;
      const y1 = Math.min(...ms.map((m) => m.y)) - 52;
      const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32;
      const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    };
    const noteRects = /* @__PURE__ */ new Map();
    const edgeLabelRect = (id) => {
      const r = edgeRoutes.get(id);
      if (r?.label) {
        const s = edgeLabelSize(formatEdgeLabel(edgeById.get(id)?.label));
        return { x: r.label.x - s.w / 2, y: r.label.y - s.h / 2, w: s.w, h: s.h };
      }
      const e = edgeById.get(id);
      if (!e) return null;
      const a = rects.get(e.from);
      const b = rects.get(e.to);
      if (!a || !b) return null;
      const mx = (a.x + a.w / 2 + b.x + b.w / 2) / 2;
      const my = (a.y + a.h / 2 + b.y + b.h / 2) / 2;
      return { x: mx - 10, y: my - 10, w: 20, h: 20 };
    };
    const anchorRect = (id) => rects.get(id) || (groupIds.has(id) ? frameRect(id) : null) || noteRects.get(id) || edgeLabelRect(id);
    for (let pass = 0; pass < 6 && pending.length; pass++) {
      for (let i = 0; i < pending.length; i++) {
        const p = pending[i];
        if (p.kind === "item" && rects.has(p.x.id)) {
          pending.splice(i--, 1);
          continue;
        }
        const pin = this.pinned.get(p.x.id);
        const place = p.x.place;
        const ar2 = place ? anchorRect(place.anchor) : null;
        if (place && !ar2 && !pin) continue;
        if (p.kind === "comp") {
          const b = blocks.get(p.x.id);
          const own = /* @__PURE__ */ new Set([p.x.id, ...b.parts.keys()]);
          const r = pin ? { x: pin.x - b.ox, y: pin.y - b.oy } : placeRel(ar2, place, b.w, b.h, [...rects].filter(([id]) => !own.has(id)).map(([, v]) => v));
          placeBlock(p.x, r.x, r.y);
        } else {
          const s = sizes.get(p.x.id);
          let r;
          if (pin) r = { x: pin.x, y: pin.y };
          else if (ar2 && place) r = placeRel(ar2, place, s.w, s.h, obstacles(p.x.id));
          else {
            const all = obstacles();
            const maxX = all.length ? Math.max(...all.map((o) => o.x + o.w)) : 40;
            const minY = all.length ? Math.min(...all.map((o) => o.y)) : 40;
            r = { x: maxX + 60, y: minY };
          }
          rects.set(p.x.id, { x: Math.round(r.x), y: Math.round(r.y), w: s.w, h: s.h });
        }
        pending.splice(i--, 1);
      }
    }
    for (const it2 of items) {
      if (it2.type !== "raw") continue;
      const s = sizes.get(it2.id);
      const ar2 = it2.anchor ? anchorRect(it2.anchor) : null;
      const pin = this.pinned.get(it2.id);
      const x = pin ? pin.x : ar2 ? ar2.x : 0;
      const y = pin ? pin.y : ar2 ? ar2.y : 0;
      rects.set(it2.id, { x, y, w: s.w, h: s.h });
    }
    const components = comps.filter((c) => rects.has(c.id)).map((c) => {
      const imp = IMPORTANCE[c.importance] || IMPORTANCE.normal;
      return {
        ...c,
        ...rects.get(c.id),
        drawing: drawing.id,
        label: this.componentLabel(c),
        core: cores.has(c.id),
        fontSize: imp.font,
        strokeWidth: imp.stroke,
        style: KINDS[c.kind],
        highlight: this.highlights.has(c.id)
      };
    });
    const edges = drawingEdges.map((e) => {
      const route = edgeRoutes.get(e.id);
      const a = rects.get(e.from);
      const b = rects.get(e.to);
      if (!route || !a || !b) return { ...e };
      const pts = route.pts.map((p) => [p[0], p[1]]);
      if (pts.length >= 2) {
        pts[0] = clipRect(a, pts[1]);
        pts[pts.length - 1] = clipRect(b, pts[pts.length - 2]);
      }
      const label = route.label;
      const formattedLbl = formatEdgeLabel(e.label);
      return {
        ...e,
        ...formattedLbl !== void 0 ? { label: formattedLbl } : {},
        points: pts,
        elbow: route.elbow,
        labelBox: label ? (({ w, h }) => ({ x: label.x - w / 2, y: label.y - h / 2, w, h }))(edgeLabelSize(formattedLbl)) : null
      };
    });
    const liveGroups = drawingGroups.filter((grp) => grp.members.some((m) => rects.has(m)));
    const groupOfAny = (id) => drawingGroups.some((gItem) => gItem.members.includes(id));
    const tagAlong = (gid) => {
      const inside = new Set(this.groups.get(gid).members);
      let grew = true;
      while (grew) {
        grew = false;
        for (const it2 of items) {
          if (inside.has(it2.id) || !it2.place || it2.place.side === "inside" && it2.place.anchor === gid) continue;
          if (inside.has(it2.place.anchor) && !groupOfAny(it2.id)) {
            inside.add(it2.id);
            grew = true;
          }
        }
      }
      return inside;
    };
    const frames = new Map(
      liveGroups.map((grp) => {
        const ms = [...tagAlong(grp.id)].map((m) => blockRects.get(m) || rects.get(m)).filter((m) => Boolean(m));
        for (const it2 of items) if (it2.place?.side === "inside" && it2.place.anchor === grp.id && rects.has(it2.id)) ms.push(rects.get(it2.id));
        const x1 = Math.min(...ms.map((m) => m.x)) - 32;
        const y1 = Math.min(...ms.map((m) => m.y)) - 52;
        const x2 = Math.max(...ms.map((m) => m.x + m.w)) + 32;
        const y2 = Math.max(...ms.map((m) => m.y + m.h)) + 32;
        return [grp.id, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }];
      })
    );
    const groupOf = (id) => liveGroups.find((grp) => grp.members.includes(id))?.id;
    const notes = this.placeNotes({ direction: dir, drawingNotes, rects, edges, frames, groupOf, anchorRect });
    for (const n of notes) noteRects.set(n.id, n);
    for (const grp of liveGroups) {
      const f = frames.get(grp.id);
      for (const n of notes) {
        if (!grp.members.includes(n.target)) continue;
        const x2 = Math.max(f.x + f.w, n.x + n.w + 16);
        const y2 = Math.max(f.y + f.h, n.y + n.h + 16);
        f.x = Math.min(f.x, n.x - 16);
        f.y = Math.min(f.y, n.y - 16);
        f.w = x2 - f.x;
        f.h = y2 - f.y;
      }
    }
    const groups = liveGroups.map((grp) => ({ ...grp, ...frames.get(grp.id), drawing: drawing.id, highlight: this.highlights.has(grp.id) }));
    const outItems = items.filter((it2) => rects.has(it2.id)).map((it2) => ({
      ...it2,
      ...rects.get(it2.id),
      drawing: drawing.id,
      content: this.itemText(it2),
      highlight: this.highlights.has(it2.id)
    }));
    return { components, edges, groups, notes, items: outItems, rects, frames, noteRects };
  }
  layout() {
    this.ensureMigrated();
    const prevWorldCompPos = /* @__PURE__ */ new Map();
    for (const c of this.lastLayout?.components || []) {
      prevWorldCompPos.set(c.id, { x: c.x, y: c.y });
    }
    this.drawingOrigins.clear();
    if (this.drawings.size === 0 && this.components.size === 0 && this.items.size === 0) {
      this.lastLayout = {
        rev: ++this.rev,
        direction: this.direction,
        root: this.root,
        activeDrawing: this.activeDrawing,
        drawings: [],
        components: [],
        edges: [],
        groups: [],
        notes: [],
        items: [],
        marks: [],
        order: Object.fromEntries(this.order),
        files: [...this.files.values()]
      };
      return this.lastLayout;
    }
    const drawingsList = [...this.drawings.values()];
    if (!drawingsList.some((d) => d.id === this.activeDrawing) && drawingsList.length > 0) {
      this.activeDrawing = drawingsList[0].id;
    }
    const showFrames = drawingsList.length > 1 || drawingsList.some((d) => d.explicit);
    const DRAWING_GAP = 140;
    const PAD_X = 32;
    const PAD_TOP = 36;
    const PAD_BOTTOM = 32;
    const allComponents = [];
    const allEdges = [];
    const allGroups = [];
    const allNotes = [];
    const allItems = [];
    const layoutDrawings = [];
    const worldRects = /* @__PURE__ */ new Map();
    const worldFrames = /* @__PURE__ */ new Map();
    const worldNoteRects = /* @__PURE__ */ new Map();
    const crossEdges = [];
    for (const e of this.edges.values()) {
      const df = this.drawingOf(e.from);
      const dt2 = this.drawingOf(e.to);
      if (df && dt2 && df !== dt2) crossEdges.push(e);
    }
    let cursorX = 0;
    for (const d of drawingsList) {
      const comps = [...this.components.values()].filter((c) => (c.drawing || this.activeDrawing) === d.id);
      const items = [...this.items.values()].filter((it2) => (it2.drawing || this.activeDrawing) === d.id);
      const itemAndCompIds = /* @__PURE__ */ new Set([...comps.map((c) => c.id), ...items.map((i) => i.id)]);
      const drawingNotes = [...this.notes.values()].filter((n) => {
        const td = this.drawingOf(n.target);
        return td === d.id;
      });
      const noteIds = new Set(drawingNotes.map((n) => n.id));
      const drawingGroups = [...this.groups.values()].filter((g) => g.members.some((m) => itemAndCompIds.has(m)));
      const drawingEdges = [...this.edges.values()].filter((e) => {
        const df = this.drawingOf(e.from);
        const dt2 = this.drawingOf(e.to);
        return df === d.id && dt2 === d.id || (itemAndCompIds.has(e.from) || noteIds.has(e.from)) && (itemAndCompIds.has(e.to) || noteIds.has(e.to));
      });
      const local = this.layoutDrawing({ drawing: d, comps, items, edges: drawingEdges, groups: drawingGroups, notes: drawingNotes });
      const boundsList = [
        ...local.components.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
        ...local.items.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })),
        ...local.groups.map((g) => ({ x: g.x, y: g.y, w: g.w, h: g.h })),
        ...local.notes.map((n) => ({ x: n.x, y: n.y, w: n.w, h: n.h }))
      ];
      for (const e of local.edges) {
        if (e.labelBox) boundsList.push(e.labelBox);
        for (const [px, py] of e.points || []) boundsList.push({ x: px, y: py, w: 1, h: 1 });
      }
      const validBounds = boundsList.filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
      let dx = 0;
      let dy = 0;
      let frame;
      if (!showFrames) {
        if (validBounds.length) {
          const minX = Math.min(...validBounds.map((r) => r.x));
          const minY = Math.min(...validBounds.map((r) => r.y));
          const maxX = Math.max(...validBounds.map((r) => r.x + r.w));
          const maxY = Math.max(...validBounds.map((r) => r.y + r.h));
          const hasPinned = comps.some((c) => this.pinned.has(c.id)) || items.some((it2) => this.pinned.has(it2.id));
          if (!hasPinned) {
            const anchor = local.components.find((c) => c.core && prevWorldCompPos.has(c.id)) || local.components.find((c) => prevWorldCompPos.has(c.id));
            if (anchor) {
              const prevPos = prevWorldCompPos.get(anchor.id);
              dx = Math.round(prevPos.x - anchor.x);
              dy = Math.round(prevPos.y - anchor.y);
            }
          }
          frame = { x: minX - PAD_X + dx, y: minY - PAD_TOP + dy, w: maxX - minX + PAD_X * 2, h: maxY - minY + PAD_TOP + PAD_BOTTOM };
        } else {
          frame = { x: 0, y: 0, w: 460, h: 300 };
        }
      } else if (validBounds.length) {
        const minX = Math.min(...validBounds.map((r) => r.x));
        const minY = Math.min(...validBounds.map((r) => r.y));
        const maxX = Math.max(...validBounds.map((r) => r.x + r.w));
        const maxY = Math.max(...validBounds.map((r) => r.y + r.h));
        const frameW = Math.max(360, Math.round(maxX - minX + PAD_X * 2));
        const frameH = Math.max(240, Math.round(maxY - minY + PAD_TOP + PAD_BOTTOM));
        dx = Math.round(cursorX + PAD_X - minX);
        dy = Math.round(PAD_TOP - minY);
        frame = { x: cursorX, y: 0, w: frameW, h: frameH };
        cursorX += frameW + DRAWING_GAP;
      } else {
        const frameW = 460;
        const frameH = 300;
        dx = cursorX + PAD_X;
        dy = PAD_TOP;
        frame = { x: cursorX, y: 0, w: frameW, h: frameH };
        cursorX += frameW + DRAWING_GAP;
      }
      this.drawingOrigins.set(d.id, { x: dx, y: dy });
      for (const c of local.components) {
        const shifted = { ...c, x: c.x + dx, y: c.y + dy };
        allComponents.push(shifted);
        worldRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
      }
      for (const it2 of local.items) {
        const shifted = { ...it2, x: it2.x + dx, y: it2.y + dy };
        allItems.push(shifted);
        worldRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
      }
      for (const g of local.groups) {
        const shifted = { ...g, x: g.x + dx, y: g.y + dy };
        allGroups.push(shifted);
        worldFrames.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
      }
      for (const n of local.notes) {
        const shifted = { ...n, x: n.x + dx, y: n.y + dy };
        allNotes.push(shifted);
        worldNoteRects.set(shifted.id, { x: shifted.x, y: shifted.y, w: shifted.w, h: shifted.h });
      }
      for (const e of local.edges) {
        allEdges.push({
          ...e,
          ...e.points ? { points: e.points.map(([px, py]) => [px + dx, py + dy]) } : {},
          ...e.labelBox ? { labelBox: { ...e.labelBox, x: e.labelBox.x + dx, y: e.labelBox.y + dy } } : {}
        });
      }
      const linkedTo = /* @__PURE__ */ new Set();
      for (const x of [...comps, ...items, ...drawingGroups, ...drawingEdges]) {
        const link = x.look?.link?.trim();
        const m = link ? /^#drawing:([a-z0-9-]+)$/i.exec(link) : null;
        if (m) {
          const target = this.resolveDrawing(m[1]);
          if (target && target.id !== d.id) linkedTo.add(target.id);
        }
      }
      layoutDrawings.push({
        id: d.id,
        title: d.title,
        direction: d.direction,
        root: d.root,
        x: frame.x,
        y: frame.y,
        w: frame.w,
        h: frame.h,
        elementCount: comps.length + items.length,
        active: d.id === this.activeDrawing,
        explicit: d.explicit,
        ...linkedTo.size ? { linkedTo: [...linkedTo] } : {}
      });
    }
    for (const e of crossEdges) {
      allEdges.push({ ...e });
    }
    const worldAnchorRect = (id) => worldRects.get(id) || worldFrames.get(id) || worldNoteRects.get(id) || null;
    const marks = [...this.marks.values()].map((m) => {
      const r = worldAnchorRect(m.target);
      return r ? { ...m, x: r.x, y: r.y, w: r.w, h: r.h } : null;
    }).filter((m) => Boolean(m));
    const activeD = this.drawings.get(this.activeDrawing);
    if (activeD) {
      this.direction = activeD.direction;
      this.root = activeD.root;
    }
    this.lastLayout = {
      rev: ++this.rev,
      direction: this.direction,
      root: this.root,
      activeDrawing: this.activeDrawing,
      drawings: layoutDrawings,
      components: allComponents,
      edges: allEdges,
      groups: allGroups,
      notes: allNotes,
      items: allItems,
      marks,
      order: Object.fromEntries(this.order),
      files: [...this.files.values()]
    };
    return this.lastLayout;
  }
  // A note goes right next to what it talks about, in the first free spot
  // around it, the way you'd scribble beside a box rather than in a corner.
  placeNotes({
    direction,
    drawingNotes,
    rects,
    edges,
    frames,
    groupOf,
    anchorRect
  }) {
    const placed = [];
    const boxes = [...rects.values()];
    const labels = edges.filter((e) => Boolean(e.labelBox)).map((e) => e.labelBox);
    const segs = [];
    for (const e of edges) {
      if (!e.points) continue;
      for (let i = 1; i < e.points.length; i++) segs.push([e.points[i - 1], e.points[i]]);
    }
    const gap = 30;
    const preferBelow = !(direction === "TB" || direction === "BT");
    const out = [];
    for (const n of drawingNotes) {
      const { w, h } = noteSize(n.text);
      const t = rects.get(n.target) || frames.get(n.target) || anchorRect(n.target);
      if (!t) continue;
      if (n.place) {
        const ar2 = anchorRect(n.place.anchor) || t;
        const r = placeRel(ar2, n.place, w, h, [...boxes, ...placed]);
        const spot2 = { x: Math.round(r.x), y: Math.round(r.y), w, h };
        placed.push(spot2);
        boxes.push(spot2);
        out.push({ ...n, ...spot2 });
        continue;
      }
      const ownGroup = this.components.has(n.target) || this.items.has(n.target) ? groupOf(n.target) : n.target;
      const own = ownGroup ? frames.get(ownGroup) : void 0;
      const members = new Set(ownGroup ? this.groups.get(ownGroup)?.members || [] : []);
      const stretchHits = (r) => {
        if (!own) return false;
        const x1 = Math.min(own.x, r.x - 16);
        const y1 = Math.min(own.y, r.y - 16);
        const f = { x: x1, y: y1, w: Math.max(own.x + own.w, r.x + r.w + 16) - x1, h: Math.max(own.y + own.h, r.y + r.h + 16) - y1 };
        return [...rects].some(([id, c]) => !members.has(id) && overlaps(f, c, 8) && !overlaps(own, c, 0)) || [...frames].some(([gid, g]) => gid !== ownGroup && overlaps(f, g, 8));
      };
      const blocked = (r) => boxes.some((b) => overlaps(r, b, 22)) || labels.some((b) => overlaps(r, b, 6)) || placed.some((b) => overlaps(r, b, 12)) || [...frames].some(([gid, f]) => gid !== ownGroup && overlaps(r, f, 10)) || segs.some(([p, q2]) => segHitsRect(p, q2, { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 })) || stretchHits(r);
      const cx = t.x + t.w / 2;
      const cy = t.y + t.h / 2;
      const spots = (d) => {
        const below = [[cx - w / 2, t.y + t.h + d], [t.x, t.y + t.h + d], [t.x + t.w - w, t.y + t.h + d]];
        const above = [[cx - w / 2, t.y - h - d], [t.x, t.y - h - d], [t.x + t.w - w, t.y - h - d]];
        const right = [[t.x + t.w + d, cy - h / 2], [t.x + t.w + d, t.y], [t.x + t.w + d, t.y + t.h - h]];
        const left = [[t.x - w - d, cy - h / 2], [t.x - w - d, t.y], [t.x - w - d, t.y + t.h - h]];
        return preferBelow ? [...below, ...above, ...right, ...left] : [...right, ...left, ...below, ...above];
      };
      let spot = null;
      for (let k = 0; k < 8 && !spot; k++) {
        for (const [x, y] of spots(gap + k * 36)) {
          const r = { x: Math.round(x), y: Math.round(y), w, h };
          if (!blocked(r)) {
            spot = r;
            break;
          }
        }
      }
      if (!spot) spot = { x: Math.round(cx - w / 2), y: Math.round(t.y + t.h + gap), w, h };
      placed.push(spot);
      boxes.push(spot);
      out.push({ ...n, ...spot });
    }
    return out;
  }
  // ---- reading -----------------------------------------------------------
  summary(viewedDrawing) {
    this.ensureMigrated();
    const lines = [];
    if (this.viewport && Number.isFinite(this.viewport.width) && Number.isFinite(this.viewport.height)) {
      lines.push(`Viewport: ${Math.round(this.viewport.width)}\xD7${Math.round(this.viewport.height)} px (zoom ${Math.round((this.viewport.zoom || 1) * 100)}%).`);
    }
    const multi = this.drawings.size > 1 || [...this.drawings.values()].some((d) => d.explicit);
    if (!this.components.size && !this.items.size && !this.userSummary.length && !multi) {
      lines.push("The board is empty.");
      return lines.join("\n");
    }
    const L = this.layout();
    const rep = this.viewportReport();
    if (rep) {
      const fitPct = Math.round(rep.fitZoom * 100);
      const status = rep.crowded ? " (crowded \u2014 text shrinks below comfortable reading size if zoomed to fit)" : "";
      lines.push(`Active drawing size: ${rep.drawingW}\xD7${rep.drawingH} px (fits viewport at ${fitPct}%)${status}.`);
    }
    if (L.drawings.length > 1 || L.drawings.some((d) => d.explicit)) {
      lines.push("Drawings (side-by-side, left to right):");
      for (const d of L.drawings) {
        const linksStr = d.linkedTo?.length ? ` [links to: ${d.linkedTo.join(", ")}]` : "";
        lines.push(`- ${d.id}: "${d.title}"${d.active ? " (active)" : ""} (${d.direction}${d.root ? ` tree from ${d.root}` : ""}, ${d.elementCount} items)${linksStr}`);
      }
      if (viewedDrawing && viewedDrawing !== this.activeDrawing && this.drawings.has(viewedDrawing)) {
        const vd = this.drawings.get(viewedDrawing);
        lines.push(`User is currently viewing drawing: ${vd.id} ("${vd.title}").`);
      }
    }
    const lookStr = (l) => {
      const keys = Object.entries(l || {}).filter(([k]) => k !== "layer");
      return keys.length ? ` {${keys.map(([k, v]) => `${k}: ${String(v)}`).join(", ")}}` : "";
    };
    const placeStr = (p) => p ? ` ${p.side} ${p.anchor}` : "";
    const drawingTag = (dId) => this.drawings.size > 1 && dId ? ` [drawing ${dId}]` : "";
    const groupOf = (id) => [...this.groups.values()].find((g) => g.members.includes(id));
    if (this.components.size) {
      lines.push("Components:");
      for (const c of this.components.values()) {
        const grp = groupOf(c.id);
        lines.push(`- ${c.id}: "${c.label}" (${c.kind}${c.importance && c.importance !== "normal" ? `, ${c.importance}` : ""})${c.icon ? ` icon ${c.icon}` : ""}${grp ? ` in group ${grp.id}` : ""}${placeStr(c.place)}${lookStr(c.look)}${drawingTag(c.drawing)}${this.pinned.has(c.id) ? " [moved by user]" : ""}`);
      }
    }
    if (this.items.size) {
      lines.push("Drawn items:");
      for (const it2 of this.items.values()) {
        const what = it2.type === "raw" ? `${(it2.elements || []).length} raw elements` : it2.type === "image" ? "image" : `"${this.itemText(it2).replace(/\n/g, " / ")}"`;
        const grp = groupOf(it2.id);
        lines.push(`- ${it2.id}: ${it2.type} ${what}${placeStr(it2.place)}${it2.anchor ? ` relative to ${it2.anchor}` : ""}${grp ? ` in group ${grp.id}` : ""}${lookStr(it2.look)}${drawingTag(it2.drawing)}`);
      }
    }
    if (this.edges.size) {
      lines.push("Connections:");
      for (const e of this.edges.values()) lines.push(`- ${e.id}: ${e.from} -> ${e.to}${e.label ? ` "${e.label}"` : ""}${e.style === "dashed" ? " (dashed)" : ""}${lookStr(e.look)}`);
    }
    if (this.groups.size) {
      lines.push("Groups:");
      for (const g of this.groups.values()) lines.push(`- ${g.id}: "${g.label}" = [${g.members.join(", ")}]${lookStr(g.look)}`);
    }
    if (this.notes.size) {
      lines.push("Notes:");
      for (const n of this.notes.values()) lines.push(`- ${n.id} on ${n.target}: "${n.text}"`);
    }
    if (this.marks.size) {
      lines.push("Marks:");
      for (const m of this.marks.values()) lines.push(`- ${m.mark} on ${m.target}`);
    }
    const placed = [
      ...L.components.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.w, h: c.h })),
      ...L.items.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h })),
      ...L.notes.map((n) => ({ id: n.id, x: n.x, y: n.y, w: n.w, h: n.h }))
    ].filter((r) => [r.x, r.y, r.w, r.h].every(Number.isFinite));
    if (placed.length) {
      const x1 = Math.min(...placed.map((r) => r.x));
      const x2 = Math.max(...placed.map((r) => r.x + r.w));
      const y1 = Math.min(...placed.map((r) => r.y));
      const y2 = Math.max(...placed.map((r) => r.y + r.h));
      const third = (v, a, b, names) => b - a < 1 ? names[1] : names[Math.min(2, Math.floor((v - a) / (b - a) * 3))];
      const mode = this.root ? `a tree hanging ${{ TB: "down", BT: "up", LR: "right", RL: "left" }[this.direction]} from ${this.root}` : `flowing ${{ LR: "left to right", RL: "right to left", TB: "top to bottom", BT: "bottom to top" }[this.direction]}`;
      lines.push(`Where things are, as drawn (layout: ${mode}; x grows right, y grows down):`);
      for (const r of placed) {
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const row = third(cy, y1, y2, ["top", "middle", "bottom"]);
        const col = third(cx, x1, x2, ["left", "centre", "right"]);
        lines.push(`- ${r.id}: ${row === "middle" && col === "centre" ? "centre" : `${row} ${col}`} (x ${Math.round(r.x - x1)}, y ${Math.round(r.y - y1)}, ${Math.round(r.w)}x${Math.round(r.h)})`);
      }
    }
    if (this.userSummary.length) {
      lines.push("Drawn by the user:");
      for (const u of this.userSummary) lines.push(`- ${u.desc}`);
    }
    return lines.join("\n");
  }
  /** Export semantic board state as plain JSON-serializable data. */
  exportState() {
    this.ensureMigrated();
    return {
      version: 1,
      direction: this.direction,
      root: this.root,
      activeDrawing: this.activeDrawing,
      drawings: [...this.drawings.values()],
      components: [...this.components.values()],
      edges: [...this.edges.values()],
      groups: [...this.groups.values()],
      notes: [...this.notes.values()],
      items: [...this.items.values()],
      marks: [...this.marks.values()],
      order: [...this.order.entries()],
      pinned: [...this.pinned.entries()],
      files: [...this.files.values()],
      userElements: this.userElements,
      userSummary: this.userSummary
    };
  }
  /** Replace the current board with a previously exported semantic state. */
  importState(state) {
    this.reset();
    const validDirs = /* @__PURE__ */ new Set(["LR", "TB", "RL", "BT"]);
    this.direction = validDirs.has(state.direction) ? state.direction : "LR";
    this.root = typeof state.root === "string" ? state.root : null;
    if (Array.isArray(state.drawings) && state.drawings.length > 0) {
      for (const d of state.drawings) {
        if (!d?.id) continue;
        this.drawings.set(d.id, {
          id: d.id,
          title: d.title || d.id,
          direction: validDirs.has(d.direction) ? d.direction : "LR",
          root: typeof d.root === "string" ? d.root : null,
          explicit: Boolean(d.explicit),
          createdAt: typeof d.createdAt === "number" ? d.createdAt : Date.now(),
          lastAdded: typeof d.lastAdded === "string" ? d.lastAdded : null
        });
      }
      this.activeDrawing = typeof state.activeDrawing === "string" && this.drawings.has(state.activeDrawing) ? state.activeDrawing : [...this.drawings.keys()][0] || "main";
      const activeD = this.drawings.get(this.activeDrawing);
      if (activeD) {
        this.direction = activeD.direction;
        this.root = activeD.root;
      }
    }
    for (const c of state.components || []) if (c?.id) this.components.set(c.id, c);
    for (const e of state.edges || []) if (e?.id) this.edges.set(e.id, e);
    for (const g of state.groups || []) if (g?.id) this.groups.set(g.id, g);
    for (const n of state.notes || []) if (n?.id) this.notes.set(n.id, n);
    for (const it2 of state.items || []) if (it2?.id) this.items.set(it2.id, it2);
    for (const m of state.marks || []) if (m?.id) this.marks.set(m.id, m);
    for (const pair of state.order || []) {
      if (Array.isArray(pair) && pair[0] && (pair[1] === "front" || pair[1] === "back")) {
        this.order.set(pair[0], pair[1]);
      }
    }
    for (const pair of state.pinned || []) {
      if (Array.isArray(pair) && pair[0] && pair[1] && Number.isFinite(pair[1].x) && Number.isFinite(pair[1].y)) {
        this.pinned.set(pair[0], { x: pair[1].x, y: pair[1].y });
      }
    }
    for (const f of state.files || []) if (f?.id) this.files.set(f.id, f);
    this.userElements = Array.isArray(state.userElements) ? state.userElements : [];
    this.userSummary = Array.isArray(state.userSummary) ? state.userSummary : [];
    this.ensureMigrated(typeof state.title === "string" && state.title && state.title !== "Whiteboard" ? state.title : "Overview");
    this.highlights.clear();
    this.lastLayout = null;
    this.rev = 1;
  }
};

// src/server/hub.ts
import http from "node:http";
import fs2 from "node:fs";
import path2 from "node:path";
import crypto2 from "node:crypto";

// node_modules/ws/wrapper.mjs
var import_stream = __toESM(require_stream(), 1);
var import_extension = __toESM(require_extension(), 1);
var import_permessage_deflate = __toESM(require_permessage_deflate(), 1);
var import_receiver = __toESM(require_receiver(), 1);
var import_sender = __toESM(require_sender(), 1);
var import_subprotocol = __toESM(require_subprotocol(), 1);
var import_websocket = __toESM(require_websocket(), 1);
var import_websocket_server = __toESM(require_websocket_server(), 1);
var wrapper_default = import_websocket.default;

// src/server/voice.ts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
var CONFIG_FILE = process.env.WHITEBOARD_VOICE_CONFIG || path.join(os.homedir(), ".config", "whiteboard", "voice.json");
var ENV_KEYS = {
  elevenlabs: "ELEVENLABS_API_KEY",
  openai: "OPENAI_API_KEY",
  deepgram: "DEEPGRAM_API_KEY"
};
var PROVIDERS = Object.keys(ENV_KEYS);
var isHosted = () => process.env.SKISS_HOSTED === "1";
var TECH_TERMS = [
  "URL",
  "API",
  "REST",
  "gRPC",
  "HTTP",
  "HTTPS",
  "WebSocket",
  "JSON",
  "CDN",
  "DNS",
  "S3",
  "SQL",
  "NoSQL",
  "Postgres",
  "MySQL",
  "Redis",
  "Kafka",
  "RabbitMQ",
  "SQS",
  "DynamoDB",
  "Cassandra",
  "MongoDB",
  "Elasticsearch",
  "Kubernetes",
  "Docker",
  "Lambda",
  "load balancer",
  "cache",
  "queue",
  "shard",
  "replica",
  "microservice",
  "OAuth",
  "JWT",
  "SDK",
  "CLI",
  "UI",
  "latency",
  "throughput",
  "QPS",
  "idempotent",
  "webhook",
  "cron"
];
var OPENAI_VOICES = ["ash", "coral", "ballad", "sage", "verse", "alloy", "echo", "shimmer", "nova", "onyx", "fable"];
var DEFAULT_ELEVEN_VOICE = "JBFqnCBsd6RMkjVDRZzb";
function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch {
    return {};
  }
}
function writeConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true, mode: 448 });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + "\n", { mode: 384 });
  try {
    fs.chmodSync(CONFIG_FILE, 384);
  } catch {
  }
}
var MOCK = !!process.env.WHITEBOARD_VOICE_MOCK;
function mockWav(text) {
  const rate = 16e3;
  const secs = Math.min(6, 0.4 + text.length / 16);
  const n = Math.round(rate * secs);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(i / 8) * 600), 44 + i * 2);
  return buf;
}
function keyFor(provider) {
  if (MOCK) return "mock";
  if (isHosted()) return process.env[ENV_KEYS[provider]] || "";
  return process.env[ENV_KEYS[provider]] || readConfig().keys?.[provider] || "";
}
function hostedForbidden() {
  const e = new Error("Voice keys are managed by Skiss.");
  e.status = 403;
  return e;
}
function voiceStatus(opts = {}) {
  const hosted = isHosted();
  const cfg = hosted ? {} : readConfig();
  const keys = Object.fromEntries(PROVIDERS.map((p) => [p, !!keyFor(p)]));
  const fromEnv = Object.fromEntries(PROVIDERS.map((p) => [p, !!process.env[ENV_KEYS[p]]]));
  const reqTts = opts.defaultTts || process.env.SKISS_DEFAULT_TTS || "";
  const reqStt = opts.defaultStt || process.env.SKISS_DEFAULT_STT || "";
  const defaultTts = keys.elevenlabs ? "elevenlabs" : keys.openai ? "openai" : "browser";
  const defaultStt = keys.elevenlabs ? "elevenlabs" : keys.openai ? "openai" : keys.deepgram ? "deepgram" : "browser";
  const tts = reqTts === "browser" || (reqTts === "elevenlabs" || reqTts === "openai") && keys[reqTts] ? reqTts : defaultTts;
  const stt = reqStt === "browser" || PROVIDERS.includes(reqStt) && keys[reqStt] ? reqStt : defaultStt;
  const out = {
    keys,
    fromEnv,
    // What the page uses unless the person picked something else.
    tts,
    stt,
    voices: { openai: OPENAI_VOICES },
    elevenVoice: opts.elevenVoice || cfg.elevenlabs_voice || DEFAULT_ELEVEN_VOICE
  };
  if (hosted) out.hosted = true;
  else out.configFile = CONFIG_FILE.replace(os.homedir(), "~");
  return out;
}
function saveKey(provider, key) {
  if (isHosted()) throw hostedForbidden();
  if (!PROVIDERS.includes(provider)) throw new Error(`Unknown provider ${provider}`);
  const p = provider;
  const cfg = readConfig();
  cfg.keys = { ...cfg.keys || {} };
  if (key) cfg.keys[p] = key.trim();
  else delete cfg.keys[p];
  writeConfig(cfg);
}
async function providerError(res, provider) {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
  }
  const e = new Error(`${provider} said ${res.status}${detail ? `: ${detail}` : ""}`);
  e.status = res.status;
  return e;
}
async function testKey(provider, key) {
  const k = key.trim();
  let res;
  if (MOCK) return;
  if (provider === "elevenlabs") res = await fetch("https://api.elevenlabs.io/v1/models", { headers: { "xi-api-key": k } });
  else if (provider === "openai") res = await fetch("https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${k}` } });
  else if (provider === "deepgram") res = await fetch("https://api.deepgram.com/v1/projects", { headers: { authorization: `Token ${k}` } });
  else throw new Error("Unknown provider");
  if (res.status === 401) throw await providerError(res, provider);
}
async function listElevenVoices() {
  const key = keyFor("elevenlabs");
  if (!key) return [];
  const res = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } });
  if (!res.ok) throw await providerError(res, "elevenlabs");
  const data = await res.json();
  return (data.voices || []).map((v) => ({
    id: v.voice_id,
    name: v.name,
    desc: [v.labels?.accent, v.labels?.gender, v.labels?.description || v.labels?.descriptive].filter(Boolean).join(", ")
  }));
}
function setElevenVoice(id) {
  if (isHosted()) throw hostedForbidden();
  const cfg = readConfig();
  cfg.elevenlabs_voice = id;
  writeConfig(cfg);
}
var clips = /* @__PURE__ */ new Map();
function sweepClips() {
  const old = Date.now() - 5 * 60 * 1e3;
  for (const [id, c] of clips) if (c.at < old) clips.delete(id);
}
async function ttsFetch(provider, text, opts) {
  if (MOCK) return new Response(new Uint8Array(mockWav(text)), { headers: { "content-type": "audio/wav" } });
  if (provider === "elevenlabs") {
    const voice = opts.voice || (isHosted() ? DEFAULT_ELEVEN_VOICE : readConfig().elevenlabs_voice || DEFAULT_ELEVEN_VOICE);
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/stream?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": keyFor("elevenlabs"), "content-type": "application/json", accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: opts.model || "eleven_flash_v2_5",
        voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true, speed: opts.rate || 1 },
        // Earlier sentences help it keep the same tone across a turn.
        ...opts.previous ? { previous_text: opts.previous.slice(-300) } : {}
      })
    });
    if (!res.ok) throw await providerError(res, "elevenlabs");
    return res;
  }
  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { authorization: `Bearer ${keyFor("openai")}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: opts.model || "gpt-4o-mini-tts",
        voice: opts.voice && OPENAI_VOICES.includes(opts.voice) ? opts.voice : "ash",
        input: text,
        response_format: "mp3",
        instructions: "You are a friendly senior engineer thinking out loud at a whiteboard with a colleague. Speak casually and warmly at a relaxed conversational pace, with natural pauses, like a real person, not an announcer."
      })
    });
    if (!res.ok) throw await providerError(res, "openai");
    return res;
  }
  throw new Error(`No text-to-speech for ${provider}`);
}
function prepareClip(provider, text, opts = {}) {
  sweepClips();
  if (!PROVIDERS.includes(provider)) throw new Error(`No text-to-speech for ${provider}`);
  const p = provider;
  if (!keyFor(p)) throw new Error(`No ${p} key saved`);
  const id = crypto.randomBytes(12).toString("hex");
  const clip = { chunks: [], done: false, error: null, listeners: /* @__PURE__ */ new Set(), at: Date.now(), mime: "audio/mpeg" };
  clips.set(id, clip);
  const notify = () => {
    for (const l of clip.listeners) l();
  };
  void (async () => {
    try {
      const res = await ttsFetch(p, text, opts);
      clip.mime = res.headers.get("content-type") || "audio/mpeg";
      if (!res.body) throw new Error("Empty response body");
      for await (const chunk of res.body) {
        clip.chunks.push(Buffer.from(chunk));
        notify();
      }
    } catch (err) {
      clip.error = err instanceof Error ? err : new Error(String(err));
    }
    clip.done = true;
    notify();
  })();
  return id;
}
function clipReady(id) {
  const clip = clips.get(id);
  if (!clip) return Promise.resolve({ error: "gone" });
  return new Promise((resolve) => {
    const check = () => {
      if (clip.error) {
        clip.listeners.delete(check);
        resolve({ error: clip.error.message });
      } else if (clip.chunks.length || clip.done) {
        clip.listeners.delete(check);
        resolve({ ok: true });
      }
    };
    clip.listeners.add(check);
    check();
  });
}
function streamClip(id, res) {
  const clip = clips.get(id);
  if (!clip) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "content-type": clip.mime, "cache-control": "no-store" });
  let sent = 0;
  const pump = () => {
    while (sent < clip.chunks.length) res.write(clip.chunks[sent++]);
    if (clip.done) {
      clip.listeners.delete(pump);
      res.end();
    }
  };
  clip.listeners.add(pump);
  res.on("close", () => clip.listeners.delete(pump));
  pump();
}
function hintTerms(hints) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const t of [...hints || [], ...TECH_TERMS]) {
    const term = String(t).replace(/\s+/g, " ").trim();
    if (!term || term.length > 40 || term.split(" ").length > 4) continue;
    const k = term.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(term);
  }
  return out.slice(0, 80);
}
async function transcribe(provider, audio, mime, { hints, title, lang } = {}) {
  if (!provider || !PROVIDERS.includes(provider)) {
    throw new Error(`No speech-to-text for ${provider}`);
  }
  const p = provider;
  const key = keyFor(p);
  if (!key) throw new Error(`No ${p} key saved`);
  const terms = hintTerms(hints);
  if (MOCK) return `mock transcript of ${audio.length} bytes`;
  const ext = mime.includes("wav") ? "wav" : mime.includes("mp4") ? "mp4" : mime.includes("ogg") ? "ogg" : "webm";
  const file = new Blob([new Uint8Array(audio)], { type: mime });
  const language = (lang || "").split("-")[0] || void 0;
  if (p === "elevenlabs") {
    const attempt = async (model, withTerms) => {
      const form = new FormData();
      form.append("model_id", model);
      form.append("file", file, `speech.${ext}`);
      form.append("tag_audio_events", "false");
      if (language) form.append("language_code", language);
      if (withTerms) for (const t of terms) form.append("keyterms", t);
      return fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form });
    };
    let res = await attempt("scribe_v2", true);
    if (res.status === 400 || res.status === 422) res = await attempt("scribe_v2", false);
    if (res.status === 400 || res.status === 422) res = await attempt("scribe_v1", false);
    if (!res.ok) throw await providerError(res, "elevenlabs");
    const data = await res.json();
    return (data.text || "").trim();
  }
  if (p === "openai") {
    const form = new FormData();
    form.append("model", "gpt-4o-transcribe");
    form.append("file", file, `speech.${ext}`);
    if (language) form.append("language", language);
    form.append(
      "prompt",
      `A software engineer talking through a system design at a whiteboard${title ? `, about "${title}"` : ""}. Terms that may come up: ${terms.join(", ")}.`
    );
    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form });
    if (!res.ok) throw await providerError(res, "openai");
    const data = await res.json();
    return (data.text || "").trim();
  }
  if (p === "deepgram") {
    const q2 = new URLSearchParams({ model: "nova-3", smart_format: "true", punctuate: "true" });
    if (language) q2.set("language", language);
    for (const t of terms.slice(0, 50)) q2.append("keyterm", t);
    const res = await fetch(`https://api.deepgram.com/v1/listen?${q2}`, {
      method: "POST",
      headers: { authorization: `Token ${key}`, "content-type": mime },
      body: new Uint8Array(audio)
    });
    if (!res.ok) throw await providerError(res, "deepgram");
    const data = await res.json();
    return (data.results?.channels?.[0]?.alternatives?.[0]?.transcript || "").trim();
  }
  throw new Error(`No speech-to-text for ${provider}`);
}

// src/server/hub.ts
var MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};
var Hub = class {
  webRoot;
  onMessage;
  getSnapshot;
  getMetrics;
  onApiMetric;
  onClientChange;
  log;
  clients;
  pending;
  seq;
  port;
  starting;
  mode;
  remoteUrl;
  relayWs;
  remoteClientCount;
  preferredMode;
  preferredRelayUrl;
  activeRelayBaseUrl;
  _switching;
  sessionId;
  hostSecret;
  viewToken;
  closing;
  _relayRetry;
  _relayReconnectTimer;
  _retryingRelay;
  wss;
  server;
  constructor({ webRoot: webRoot2, onMessage, getSnapshot, getMetrics, onApiMetric, onClientChange, log: log2 }) {
    this.webRoot = webRoot2;
    this.onMessage = onMessage;
    this.getSnapshot = getSnapshot;
    this.getMetrics = getMetrics;
    this.onApiMetric = onApiMetric;
    this.onClientChange = onClientChange;
    this.log = log2;
    this.clients = /* @__PURE__ */ new Set();
    this.pending = /* @__PURE__ */ new Map();
    this.seq = 0;
    this.port = null;
    this.starting = null;
    this.mode = null;
    this.remoteUrl = null;
    this.relayWs = null;
    this.remoteClientCount = 0;
    this.preferredMode = null;
    this.preferredRelayUrl = null;
    this.activeRelayBaseUrl = null;
    this._switching = null;
    this.sessionId = crypto2.randomBytes(9).toString("base64url");
    this.hostSecret = crypto2.randomBytes(24).toString("hex");
    this.viewToken = crypto2.randomBytes(16).toString("hex");
    this.closing = false;
    this._relayRetry = 500;
    this._relayReconnectTimer = null;
    this._retryingRelay = null;
    this.wss = null;
    this.server = null;
  }
  get url() {
    return this.mode === "relay" ? this.remoteUrl : this.port ? `http://localhost:${this.port}/` : null;
  }
  get connected() {
    return this.mode === "relay" ? this.remoteClientCount > 0 : this.clients.size > 0;
  }
  _wantLocal() {
    return process.env.SKISS_LOCAL === "1" || process.env.WHITEBOARD_LOCAL === "1" || Boolean(process.env.WHITEBOARD_PORT) && !process.env.SKISS_URL;
  }
  _effectiveWantLocal() {
    if (this.preferredMode === "local") return true;
    if (this.preferredMode === "cloud") return false;
    return this._wantLocal();
  }
  _effectiveRelayBaseUrl() {
    return (this.preferredRelayUrl || process.env.SKISS_URL || "https://skiss.dev").replace(/\/+$/, "");
  }
  closeLocal() {
    for (const ws of this.clients) {
      try {
        ws.close();
      } catch {
      }
    }
    this.clients.clear();
    try {
      this.wss?.close();
    } catch {
    }
    try {
      this.server?.close();
    } catch {
    }
    this.wss = null;
    this.server = null;
    this.port = null;
  }
  closeRelay() {
    if (this._relayReconnectTimer) {
      clearTimeout(this._relayReconnectTimer);
      this._relayReconnectTimer = null;
    }
    const oldWs = this.relayWs;
    this.relayWs = null;
    this.remoteClientCount = 0;
    this.remoteUrl = null;
    this.activeRelayBaseUrl = null;
    for (const [seq, entry] of this.pending) {
      this.pending.delete(seq);
      entry.done({ seq, dropped: true });
    }
    if (oldWs) {
      try {
        if (oldWs.readyState === 1) oldWs.close(4e3);
        else oldWs.terminate();
      } catch {
      }
    }
  }
  closeAll() {
    this.closing = true;
    this.closeRelay();
    this.closeLocal();
  }
  async start({
    retryRelay = false,
    mode,
    url
  } = {}) {
    if (typeof url === "string") {
      const trimmed = url.trim().replace(/\/+$/, "");
      if (trimmed) {
        this.preferredRelayUrl = trimmed;
        if (!mode) mode = "cloud";
      } else if (url === "") {
        this.preferredRelayUrl = null;
      }
    }
    if (mode === "local" || mode === "cloud") {
      this.preferredMode = mode;
    }
    if (!this.starting) {
      this.starting = this._listen();
      return this.starting;
    }
    await this.starting;
    if (this._switching) await this._switching;
    if (this._effectiveWantLocal()) {
      if (this.mode !== "local") {
        this._switching = this._switchToLocal().finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
    } else {
      const targetBase = this._effectiveRelayBaseUrl();
      if (this.mode === "local" && (retryRelay || mode === "cloud" || Boolean(url && url.trim()))) {
        this._switching = this._upgradeToRelay(targetBase).finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
      if (this.mode === "relay" && this.activeRelayBaseUrl !== targetBase) {
        this._switching = this._switchRelay(targetBase).finally(() => {
          this._switching = null;
        });
        return this._switching;
      }
    }
    return this.url;
  }
  async _upgradeToRelay(baseUrl = this._effectiveRelayBaseUrl()) {
    try {
      await this._connectRelay(baseUrl);
      this.closeLocal();
      this.mode = "relay";
      this.activeRelayBaseUrl = baseUrl;
      this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
      this.starting = Promise.resolve(this.remoteUrl);
      this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
      return this.remoteUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`relay ${baseUrl} still unavailable (${msg}); staying on localhost`);
      return this.url;
    }
  }
  async _switchToLocal() {
    this.closeRelay();
    const url = await this._listenLocal();
    this.starting = Promise.resolve(url);
    return url;
  }
  async _switchRelay(baseUrl) {
    this.closeRelay();
    try {
      await this._connectRelay(baseUrl);
      this.mode = "relay";
      this.activeRelayBaseUrl = baseUrl;
      this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
      this.starting = Promise.resolve(this.remoteUrl);
      this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
      return this.remoteUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`relay ${baseUrl} unavailable (${msg}); falling back to localhost`);
      const url = await this._listenLocal();
      this.starting = Promise.resolve(url);
      return url;
    }
  }
  async _listen() {
    if (!this._effectiveWantLocal()) {
      const baseUrl = this._effectiveRelayBaseUrl();
      try {
        await this._connectRelay(baseUrl);
        this.mode = "relay";
        this.activeRelayBaseUrl = baseUrl;
        this.remoteUrl = `${baseUrl}/s/${this.sessionId}#${this.viewToken}`;
        this.log(`board relay on ${baseUrl}/s/${this.sessionId}`);
        return this.remoteUrl;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.log(`relay ${baseUrl} unavailable (${msg}); falling back to localhost`);
      }
    }
    return this._listenLocal();
  }
  async _listenLocal() {
    const first = Number(process.env.WHITEBOARD_PORT || 3737);
    for (let port = first; port < first + 20; port++) {
      try {
        await this._tryPort(port);
        this.mode = "local";
        this.port = port;
        this.log(`board server on ${this.url}`);
        return this.url;
      } catch (err) {
        if (err.code !== "EADDRINUSE") throw err;
      }
    }
    throw new Error("No free port for the whiteboard server");
  }
  _connectRelay(baseUrl, { initial = true } = {}) {
    const wsBase = baseUrl.replace(/^http/i, "ws");
    const wsUrl = `${wsBase}/ws/host?session=${encodeURIComponent(this.sessionId)}`;
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new wrapper_default(wsUrl, {
        headers: {
          "x-skiss-host-secret": this.hostSecret,
          "x-skiss-view-token": this.viewToken
        }
      });
      const timer = initial ? setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.terminate();
        } catch {
        }
        reject(new Error("timeout"));
      }, 4e3) : null;
      let pingTimer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (pingTimer) clearInterval(pingTimer);
      };
      const fail = (err) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      ws.on("open", () => {
        this.relayWs = ws;
        pingTimer = setInterval(() => {
          if (ws.readyState === 1) try {
            ws.ping();
          } catch {
          }
        }, 25e3);
        pingTimer.unref();
      });
      ws.on("message", (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (msg.type === "relay:ready") {
          if (timer) clearTimeout(timer);
          this._relayRetry = 500;
          if (!settled) {
            settled = true;
            resolve();
          }
          return;
        }
        if (msg.type === "relay:client_joined") {
          this.remoteClientCount = typeof msg.count === "number" ? msg.count : this.remoteClientCount + 1;
          this.log(`remote page connected (${this.remoteClientCount})`);
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({
              type: "relay:to_client",
              clientId: msg.clientId,
              payload: { type: "snapshot", ...this.getSnapshot() }
            }));
          }
          if (!this.closing) this.onClientChange?.(this.remoteClientCount);
          return;
        }
        if (msg.type === "relay:client_left") {
          this.remoteClientCount = typeof msg.count === "number" ? msg.count : Math.max(0, this.remoteClientCount - 1);
          this.log(`remote page disconnected (${this.remoteClientCount})`);
          if (this.remoteClientCount === 0) {
            for (const [seq, entry] of this.pending) {
              this.pending.delete(seq);
              entry.done({ seq, dropped: true });
            }
          }
          if (!this.closing) this.onClientChange?.(this.remoteClientCount);
          return;
        }
        if (msg.type === "relay:from_client") {
          const payload = msg.payload;
          if (!payload) return;
          if (payload.type === "ack") {
            const entry = this.pending.get(payload.seq);
            if (entry) {
              this.pending.delete(payload.seq);
              entry.done(payload);
            }
            return;
          }
          this.onMessage(payload, ws);
          return;
        }
        if (msg.type === "relay:api_metric") {
          this.onApiMetric?.(msg.ev);
        }
      });
      ws.on("error", (err) => {
        fail(err);
      });
      ws.on("close", (code) => {
        cleanup();
        const isCurrent = this.relayWs === ws;
        if (isCurrent) this.relayWs = null;
        if (!settled) {
          fail(new Error(`closed (${code})`));
          return;
        }
        if (isCurrent && code === 4404 && this.remoteClientCount > 0) {
          this.remoteClientCount = 0;
          if (!this.closing) this.onClientChange?.(0);
        }
        if (isCurrent && !this.closing && this.mode === "relay" && code !== 4e3 && code !== 4404) {
          this._scheduleRelayReconnect(baseUrl);
        }
      });
    });
  }
  _scheduleRelayReconnect(baseUrl) {
    if (this._relayReconnectTimer || this.closing) return;
    const wait = this._relayRetry;
    this._relayRetry = Math.min(5e3, this._relayRetry * 1.5);
    this._relayReconnectTimer = setTimeout(() => {
      this._relayReconnectTimer = null;
      if (this.closing || this.mode !== "relay" || this.activeRelayBaseUrl !== baseUrl) return;
      this._connectRelay(baseUrl, { initial: false }).catch(() => {
        this._scheduleRelayReconnect(baseUrl);
      });
    }, wait);
    this._relayReconnectTimer.unref();
  }
  _tryPort(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._serve(req, res));
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        server.removeListener("error", reject);
        const wss = new import_websocket_server.default({ server, path: "/ws" });
        wss.on("connection", (ws) => this._onConnection(ws));
        this.wss = wss;
        this.server = server;
        resolve();
      });
    });
  }
  _serve(req, res) {
    let p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p.startsWith("/api/")) {
      this._api(req, res, p).catch((err) => {
        const he2 = err;
        const msg = err instanceof Error ? err.message : String(err);
        this.log(`voice api ${p}: ${msg}`);
        if (!res.headersSent) json(res, he2.status === 401 ? 401 : 502, { error: msg });
        else res.end();
      });
      return;
    }
    if (p === "/") p = "/index.html";
    const file = path2.normalize(path2.join(this.webRoot, p));
    if (!file.startsWith(this.webRoot)) {
      res.writeHead(403).end();
      return;
    }
    fs2.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end("not found");
        return;
      }
      res.writeHead(200, {
        "content-type": MIME[path2.extname(file)] || "application/octet-stream",
        "cache-control": p === "/index.html" ? "no-cache" : "max-age=3600"
      });
      res.end(data);
    });
  }
  // Speech for the page. Only this page may call it: a request from any other
  // site carries a different Origin, and can't add the x-wb header without a
  // CORS preflight, which this server never approves.
  async _api(req, res, p) {
    const clip = p.match(/^\/api\/tts\/([0-9a-f]{24})$/);
    if (req.method === "GET" && clip) {
      streamClip(clip[1], res);
      return;
    }
    const origin = req.headers.origin;
    const okOrigin = !origin || origin === `http://localhost:${this.port}` || origin === `http://127.0.0.1:${this.port}`;
    if (!okOrigin || req.headers["x-wb"] !== "1") {
      res.writeHead(403).end();
      return;
    }
    if (req.method === "GET" && p === "/api/voice") {
      json(res, 200, voiceStatus());
      return;
    }
    if (req.method === "GET" && p === "/api/metrics") {
      json(res, 200, this.getMetrics ? this.getMetrics() : { turns: [] });
      return;
    }
    if (req.method === "GET" && p === "/api/voices") {
      let list = [];
      try {
        list = await listElevenVoices();
      } catch (err) {
        this.log(`voices: ${err instanceof Error ? err.message : String(err)}`);
      }
      json(res, 200, { voices: list });
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const body = await readBody(req, 25 * 1024 * 1024);
    if (p === "/api/voice/key") {
      const { provider, key } = JSON.parse(body.toString("utf8"));
      if (key) await testKey(provider, key);
      saveKey(provider, key || "");
      json(res, 200, voiceStatus());
      return;
    }
    if (p === "/api/voice/eleven-voice") {
      const { id } = JSON.parse(body.toString("utf8"));
      setElevenVoice(String(id || ""));
      json(res, 200, voiceStatus());
      return;
    }
    if (p === "/api/tts") {
      const { provider, text, voice: v, previous, rate } = JSON.parse(body.toString("utf8"));
      const t0 = Date.now();
      const id = prepareClip(provider, String(text || "").slice(0, 1e3), { voice: v, previous, rate });
      const ready = await clipReady(id);
      this.onApiMetric?.({
        kind: "tts_api",
        provider,
        textLen: String(text || "").length,
        ms: Date.now() - t0,
        error: ready.error || null
      });
      if (ready.error) {
        json(res, 502, { error: ready.error });
        return;
      }
      json(res, 200, { id, url: `/api/tts/${id}` });
      return;
    }
    if (p === "/api/stt") {
      const q2 = new URL(req.url ?? "/", "http://x").searchParams;
      const meta = JSON.parse(q2.get("meta") || "{}");
      const provider = q2.get("provider");
      const t0 = Date.now();
      const text = await transcribe(provider, body, req.headers["content-type"] || "audio/webm", meta);
      const ms = Date.now() - t0;
      this.log(`stt ${provider} ${body.length} bytes in ${ms} ms`);
      this.onApiMetric?.({ kind: "stt_api", provider: provider || "", bytes: body.length, ms });
      json(res, 200, { text });
      return;
    }
    res.writeHead(404).end();
  }
  _onConnection(ws) {
    this.clients.add(ws);
    this.log(`page connected (${this.clients.size})`);
    ws.send(JSON.stringify({ type: "snapshot", ...this.getSnapshot() }));
    if (!this.closing && this.mode !== "relay") this.onClientChange?.(this.clients.size);
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === "ack") {
        const entry = this.pending.get(msg.seq);
        if (entry) {
          this.pending.delete(msg.seq);
          entry.done(msg);
        }
        return;
      }
      this.onMessage(msg, ws);
    });
    ws.on("close", () => {
      this.clients.delete(ws);
      this.log(`page disconnected (${this.clients.size})`);
      if (this.clients.size === 0) {
        for (const [seq, entry] of this.pending) {
          this.pending.delete(seq);
          entry.done({ seq, dropped: true });
        }
      }
      if (!this.closing && this.mode !== "relay") this.onClientChange?.(this.clients.size);
    });
  }
  interruptPending() {
    for (const [seq, entry] of this.pending) {
      if (entry.type === "say" || entry.type === "step") {
        this.pending.delete(seq);
        entry.done({ seq, interrupted: true });
      }
    }
  }
  broadcast(msg) {
    if (this.mode === "relay") {
      if (this.relayWs && this.relayWs.readyState === 1) {
        this.relayWs.send(JSON.stringify({ type: "relay:broadcast", payload: msg }));
      }
      return;
    }
    const data = JSON.stringify(msg);
    for (const ws of this.clients) ws.send(data);
  }
  // Send a message and wait until a page reports it has finished showing it.
  request(msg, timeoutMs = 6e4) {
    if (!this.connected) return Promise.resolve({ noPage: true });
    const seq = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        resolve({ seq, timeout: true });
      }, timeoutMs);
      this.pending.set(seq, { type: msg.type, done: (m) => {
        clearTimeout(timer);
        resolve(m);
      } });
      this.broadcast({ ...msg, seq });
    });
  }
};
function json(res, status, obj) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(obj));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

// src/server/metrics.ts
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
var DRAW_TOOLS = /* @__PURE__ */ new Set([
  "add_component",
  "draw",
  "draw_raw",
  "connect",
  "group",
  "annotate",
  "update",
  "style",
  "move",
  "mark",
  "remove",
  "highlight",
  "set_direction",
  "clear_board"
]);
function makeStamp() {
  return (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
}
function fmtMs(ms) {
  if (ms === null || ms === void 0 || Number.isNaN(ms)) return "\u2014";
  if (ms < 1e3) return `${Math.round(ms)}ms`;
  return `${(ms / 1e3).toFixed(2)}s`;
}
function emptyTurn(turn, source, userText, startedAt) {
  return {
    turn,
    source,
    userText,
    startedAt,
    endedAt: null,
    sttMs: null,
    tailMs: null,
    listenCoalesceMs: null,
    llmFirstToolMs: null,
    firstActionMs: null,
    steps: [],
    totals: {
      totalMs: 0,
      sttMs: 0,
      coalesceMs: 0,
      llmMs: 0,
      ttsWaitMs: 0,
      drawMs: 0,
      otherToolMs: 0,
      toolCount: 0
    }
  };
}
var Metrics = class {
  sessionId;
  startedAt;
  host;
  title;
  projectDir;
  logFile;
  events;
  turns;
  lastToolEndAt;
  lastToolName;
  listenReturnedAt;
  constructor({ host = "Claude", title = "Whiteboard", projectDir = null } = {}) {
    this.sessionId = makeStamp();
    this.startedAt = Date.now();
    this.host = host;
    this.title = title;
    this.projectDir = projectDir;
    this.logFile = null;
    this.events = [];
    this.turns = [emptyTurn(0, "startup", "(session start)", this.startedAt)];
    this.lastToolEndAt = null;
    this.lastToolName = null;
    this.listenReturnedAt = null;
  }
  reset({ title, host, projectDir } = {}) {
    this.sessionId = makeStamp();
    this.startedAt = Date.now();
    if (host) this.host = host;
    if (title) this.title = title;
    if (projectDir !== void 0) this.projectDir = projectDir;
    this.logFile = null;
    this.events = [];
    this.turns = [emptyTurn(0, "startup", "(session start)", this.startedAt)];
    this.lastToolEndAt = null;
    this.lastToolName = null;
    this.listenReturnedAt = null;
    this.record({ type: "session_start", host: this.host, title: this.title });
  }
  setProjectDir(dir) {
    if (dir) this.projectDir = dir;
  }
  _ensureLogFile() {
    if (this.logFile) return this.logFile;
    const primary = path3.join(this.projectDir || process.cwd(), "whiteboard", `metrics-${this.sessionId}.jsonl`);
    try {
      fs3.mkdirSync(path3.dirname(primary), { recursive: true });
      fs3.appendFileSync(primary, "");
      this.logFile = primary;
      return this.logFile;
    } catch {
      const fallback = path3.join(os2.homedir(), ".config", "whiteboard", "metrics", `metrics-${this.sessionId}.jsonl`);
      try {
        fs3.mkdirSync(path3.dirname(fallback), { recursive: true });
        fs3.appendFileSync(fallback, "");
        this.logFile = fallback;
        return this.logFile;
      } catch {
        return null;
      }
    }
  }
  record(ev) {
    const entry = { at: Date.now(), sessionId: this.sessionId, ...ev };
    this.events.push(entry);
    if (this.events.length > 1e3) this.events.splice(0, this.events.length - 1e3);
    const file = this._ensureLogFile();
    if (file) {
      try {
        fs3.appendFileSync(file, JSON.stringify(entry) + "\n");
      } catch {
      }
    }
  }
  currentTurn() {
    if (!this.turns.length) {
      this.turns.push(emptyTurn(0, "startup", "(session start)", Date.now()));
    }
    return this.turns[this.turns.length - 1];
  }
  _recomputeTotals(t) {
    let sttMs = 0;
    let coalesceMs = 0;
    let llmMs = 0;
    let ttsWaitMs = 0;
    let drawMs = 0;
    let otherToolMs = 0;
    let toolCount = 0;
    let lastStepEnd = t.startedAt;
    for (const s of t.steps) {
      if (typeof s.at === "number" && s.at > lastStepEnd) lastStepEnd = s.at;
      if (s.kind === "stt") sttMs += s.ms || 0;
      else if (s.kind === "listen_handoff") coalesceMs += s.ms || 0;
      else if (s.kind === "llm_gap") llmMs += s.ms || 0;
      else if (s.kind === "tool") {
        toolCount++;
        if (s.name === "say") ttsWaitMs += s.ms || 0;
        else if (DRAW_TOOLS.has(s.name)) drawMs += s.ms || 0;
        else otherToolMs += s.ms || 0;
      }
    }
    const end = t.endedAt || (t.steps.length ? lastStepEnd : Date.now());
    t.totals = {
      totalMs: Math.max(0, Math.round(end - t.startedAt)),
      sttMs: Math.round(sttMs),
      coalesceMs: Math.round(coalesceMs),
      llmMs: Math.round(llmMs),
      ttsWaitMs: Math.round(ttsWaitMs),
      drawMs: Math.round(drawMs),
      otherToolMs: Math.round(otherToolMs),
      toolCount
    };
  }
  onUserMessage({
    text,
    source = "typed",
    clientTiming = null
  }) {
    const now = Date.now();
    const rawInputMs = Number(clientTiming?.totalInputMs);
    const clampedInputMs = Number.isFinite(rawInputMs) ? Math.min(12e4, Math.max(0, Math.round(rawInputMs))) : 0;
    const startedAt = now - clampedInputMs;
    const t = emptyTurn(this.turns.length, source, String(text || "").slice(0, 140), startedAt);
    if (clientTiming && (clientTiming.tailMs !== void 0 || clientTiming.sttMs !== void 0)) {
      if (clientTiming.tailMs !== void 0) t.tailMs = Math.round(Number(clientTiming.tailMs) || 0);
      if (clientTiming.sttMs !== void 0) t.sttMs = Math.round(Number(clientTiming.sttMs) || 0);
      t.steps.push({
        kind: "stt",
        name: clientTiming.mode || source,
        ms: Math.round(Number(clientTiming.totalInputMs ?? clientTiming.sttMs ?? 0) || 0),
        at: now,
        offsetMs: Math.max(0, now - t.startedAt),
        breakdown: clientTiming
      });
    }
    this.turns.push(t);
    this._recomputeTotals(t);
    this.record({ type: "turn_start", turn: t.turn, source, userText: t.userText, clientTiming });
  }
  onApiMetric(ev) {
    this.record({ ...ev, type: ev.kind });
    if (ev.kind === "tts_api") {
      const t = this.currentTurn();
      const now = Date.now();
      t.steps.push({
        kind: "tts_api",
        name: ev.provider || "tts",
        ms: Math.round(ev.ms || 0),
        detail: `${ev.textLen || 0} chars`,
        at: now,
        offsetMs: Math.max(0, now - t.startedAt),
        breakdown: ev
      });
    }
  }
  onListenWaiting() {
    const t = this.currentTurn();
    if (t.turn > 0 && t.steps.some((s) => s.kind === "tool") && !t.endedAt) {
      t.endedAt = Date.now();
      this._recomputeTotals(t);
      this.record({
        type: "turn_summary",
        turn: t.turn,
        firstActionMs: t.firstActionMs,
        llmFirstToolMs: t.llmFirstToolMs,
        totals: t.totals
      });
    }
  }
  onListenReturned({
    waitedMs,
    coalesceMs,
    hadUserMsg
  }) {
    const now = Date.now();
    this.listenReturnedAt = now;
    this.lastToolEndAt = now;
    this.lastToolName = "listen";
    const t = this.currentTurn();
    if (hadUserMsg) {
      t.listenCoalesceMs = Math.round(coalesceMs || 0);
      t.steps.push({
        kind: "listen_handoff",
        name: "listen_coalesce",
        ms: t.listenCoalesceMs,
        at: now,
        offsetMs: Math.max(0, now - t.startedAt)
      });
      this._recomputeTotals(t);
    }
    this.record({
      type: "listen_returned",
      turn: t.turn,
      waitedMs: Math.round(waitedMs || 0),
      coalesceMs: Math.round(coalesceMs || 0),
      hadUserMsg: !!hadUserMsg
    });
  }
  onToolStart(name, detail = "") {
    const startAt = Date.now();
    const t = this.currentTurn();
    if (name !== "listen" && name !== "get_metrics" && this.lastToolEndAt) {
      const gapMs = Math.max(0, startAt - this.lastToolEndAt);
      this.record({ type: "llm_gap", turn: t.turn, from: this.lastToolName, to: name, ms: gapMs });
      t.steps.push({
        kind: "llm_gap",
        name: `${this.lastToolName} -> ${name}`,
        ms: gapMs,
        at: startAt,
        offsetMs: Math.max(0, startAt - t.startedAt)
      });
      if (this.listenReturnedAt && t.llmFirstToolMs === null) {
        t.llmFirstToolMs = Math.max(0, startAt - this.listenReturnedAt);
      }
    }
    return { startAt, name, detail };
  }
  onToolEnd(handle, breakdown = null) {
    const endAt = Date.now();
    const ms = Math.max(0, endAt - handle.startAt);
    const t = this.currentTurn();
    this.lastToolEndAt = endAt;
    this.lastToolName = handle.name;
    if (handle.name !== "listen" && handle.name !== "get_metrics") {
      t.steps.push({
        kind: "tool",
        name: handle.name,
        ...handle.detail ? { detail: handle.detail } : {},
        ms,
        at: endAt,
        offsetMs: Math.max(0, endAt - t.startedAt),
        ...breakdown ? { breakdown } : {}
      });
      if (t.firstActionMs === null && (handle.name === "say" || DRAW_TOOLS.has(handle.name))) {
        t.firstActionMs = Math.max(0, (handle.name === "say" ? endAt : handle.startAt) - t.startedAt);
      }
      this._recomputeTotals(t);
    }
    this.record({
      type: "tool",
      turn: t.turn,
      name: handle.name,
      ...handle.detail ? { detail: handle.detail } : {},
      ms,
      ...breakdown ? { breakdown } : {}
    });
  }
  onSpeechDone({ textLen, ms, interrupted }) {
    const t = this.currentTurn();
    const rounded = Math.round(ms || 0);
    this.record({ type: "speech_done", turn: t.turn, textLen, ms: rounded, interrupted: !!interrupted });
    for (let i = t.steps.length - 1; i >= 0; i--) {
      const s = t.steps[i];
      if (s.kind === "tool" && s.name === "say" && s.breakdown?.spokenMs === void 0) {
        s.breakdown = { ...s.breakdown || {}, spokenMs: rounded, interrupted: !!interrupted };
        break;
      }
    }
  }
  snapshot() {
    this._ensureLogFile();
    return {
      sessionId: this.sessionId,
      startedAt: this.startedAt,
      host: this.host,
      title: this.title,
      logFile: this.logFile,
      turns: this.turns.slice(-25)
    };
  }
  formatMarkdown() {
    this._ensureLogFile();
    const lines = [
      `# Whiteboard timing metrics (${this.title})`,
      `- **Session:** \`${this.sessionId}\` (${this.host})`,
      `- **JSONL log:** ${this.logFile ? `\`${this.logFile}\`` : "(not written yet)"}`,
      ""
    ];
    const visible = this.turns.filter((t) => t.turn > 0 || t.steps.length > 0);
    if (!visible.length) {
      lines.push("No turns recorded yet.");
      return lines.join("\n");
    }
    for (const t of visible) {
      const header = t.turn === 0 ? "Startup" : `Turn ${t.turn} (${t.source})`;
      lines.push(`## ${header}: ${t.userText}`);
      const summary = [
        `Total: **${fmtMs(t.totals.totalMs)}**`,
        t.firstActionMs !== null ? `TTFR: **${fmtMs(t.firstActionMs)}**` : null,
        t.totals.sttMs ? `STT: ${fmtMs(t.totals.sttMs)}` : null,
        t.totals.coalesceMs ? `Coalesce: ${fmtMs(t.totals.coalesceMs)}` : null,
        t.totals.llmMs ? `LLM: ${fmtMs(t.totals.llmMs)}` : null,
        t.totals.ttsWaitMs ? `TTS wait: ${fmtMs(t.totals.ttsWaitMs)}` : null,
        t.totals.drawMs ? `Draw: ${fmtMs(t.totals.drawMs)}` : null,
        t.totals.otherToolMs ? `Other: ${fmtMs(t.totals.otherToolMs)}` : null
      ].filter((x) => x !== null);
      lines.push(summary.join(" \xB7 "));
      lines.push("");
      if (t.steps.length) {
        lines.push("| +Offset | Kind | Step | Duration | Details |");
        lines.push("|---:|---|---|---:|---|");
        for (const s of t.steps) {
          const label = s.detail ? `${s.name} (${s.detail})` : s.name;
          const b = s.breakdown || {};
          const notes = [
            b.tailMs !== void 0 ? `tail ${fmtMs(b.tailMs)}` : null,
            b.sttMs !== void 0 ? `stt ${fmtMs(b.sttMs)}` : null,
            b.computeMs !== void 0 ? `compute ${fmtMs(b.computeMs)}` : null,
            b.queueWaitMs !== void 0 ? `queue ${fmtMs(b.queueWaitMs)}` : null,
            b.fontsMs !== void 0 ? `fonts ${fmtMs(b.fontsMs)}` : null,
            b.animateMs !== void 0 ? `animate ${fmtMs(b.animateMs)}` : null,
            b.waitPrevSpeechMs !== void 0 ? `prevSpeech ${fmtMs(b.waitPrevSpeechMs)}` : null,
            b.ttsStartMs !== void 0 ? `ttsStart ${fmtMs(b.ttsStartMs)}` : null,
            b.spokenMs !== void 0 ? `spoken ${fmtMs(b.spokenMs)}` : null,
            b.error ? `error: ${b.error}` : null
          ].filter((x) => x !== null).join(", ");
          lines.push(`| +${fmtMs(s.offsetMs)} | ${s.kind} | ${label.replace(/\|/g, "\\|")} | ${fmtMs(s.ms)} | ${notes} |`);
        }
        lines.push("");
      }
    }
    return lines.join("\n");
  }
};

// src/server/index.ts
var here = path4.dirname(fileURLToPath(import.meta.url));
var webRoot = path4.resolve(process.env.WHITEBOARD_WEB_ROOT || path4.join(here, "web"));
var log = (...a) => console.error("[whiteboard]", ...a);
function install(server, S2) {
  const isAntigravity = /^antigravity$/i.test(process.env.WHITEBOARD_HOST || "") || process.env.__CFBundleIdentifier === "com.google.antigravity" || Boolean(process.env.ANTIGRAVITY_AGENT || process.env.ANTIGRAVITY_LS_ADDRESS);
  const hostName = process.env.WHITEBOARD_HOST || (isAntigravity ? "Antigravity" : "Claude");
  const hostProduct = isAntigravity ? "Antigravity" : "Claude Code";
  const defaultListenTimeout = Math.min(
    1800,
    Math.max(5, Number(process.env.WHITEBOARD_LISTEN_TIMEOUT) || (isAntigravity ? 120 : 600))
  );
  const rawCloseGrace = process.env.WHITEBOARD_CLOSE_GRACE_MS;
  const parsedCloseGrace = rawCloseGrace !== void 0 && rawCloseGrace !== "" ? Number(rawCloseGrace) : NaN;
  const closeGraceMs = Number.isFinite(parsedCloseGrace) && parsedCloseGrace >= 0 ? parsedCloseGrace : 2500;
  const singleTool = process.env.WHITEBOARD_SINGLE_TOOL === "1" || process.env.WHITEBOARD_SINGLE_TOOL !== "0" && /^antigravity$/i.test(process.env.WHITEBOARD_HOST || "");
  const tools = [];
  const defs = /* @__PURE__ */ new Map();
  if (!S2.board) S2.board = new Board();
  else if (!(S2.board instanceof Board)) S2.board = Object.assign(new Board(), S2.board);
  const board = S2.board;
  S2.inbox ??= [];
  S2.inboxWaiter ??= null;
  S2.transcript ??= [];
  S2.lastSeenUser ??= /* @__PURE__ */ new Map();
  S2.listening ??= false;
  S2.cutIn ??= false;
  S2.title ??= "Whiteboard";
  S2.viewedDrawing ??= null;
  S2.userDrawingEvents ??= [];
  S2.projectDir ??= null;
  S2.viewport ??= null;
  S2.finishInstruction ??= null;
  board.viewport = S2.viewport;
  board.ensureMigrated(S2.title && S2.title !== "Whiteboard" ? S2.title : "Overview");
  function updateViewport(vp) {
    if (!vp || !Number.isFinite(vp.width) || !Number.isFinite(vp.height) || vp.width <= 0 || vp.height <= 0) return;
    const zoom = Number.isFinite(vp.zoom) && vp.zoom > 0 ? Math.round(vp.zoom * 100) / 100 : 1;
    const next = {
      width: Math.round(vp.width),
      height: Math.round(vp.height),
      zoom,
      ...Number.isFinite(vp.scrollX) ? { scrollX: Math.round(vp.scrollX) } : {},
      ...Number.isFinite(vp.scrollY) ? { scrollY: Math.round(vp.scrollY) } : {}
    };
    S2.viewport = next;
    board.viewport = next;
  }
  const resolveDir = (d) => path4.resolve(d.replace(/^~(?=\/|$)/, process.env.HOME || "~"));
  const workDir = (override) => override ? resolveDir(override) : S2.projectDir || process.cwd();
  function fallbackBoardTitle(id) {
    const m = /^board-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-\d{2}$/.exec(id);
    if (m) return `Board ${m[1]} ${m[2]}:${m[3]}`;
    return id.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  function extractPlanTitle(planPath) {
    try {
      const content = fs4.readFileSync(planPath, "utf8");
      const m = /^\s*#\s+(.+)$/m.exec(content);
      return m ? m[1].trim() : null;
    } catch {
      return null;
    }
  }
  function extractStateTitle(statePath) {
    try {
      const parsed = JSON.parse(fs4.readFileSync(statePath, "utf8"));
      if (typeof parsed?.title === "string") {
        const t = parsed.title.trim();
        if (t && t !== "Whiteboard") return t;
      }
    } catch {
    }
    return null;
  }
  function discoverRecentBoards(projectDir, limit = 5) {
    const dir = path4.join(projectDir, "whiteboard");
    let names;
    try {
      names = fs4.readdirSync(dir);
    } catch {
      return [];
    }
    const entries = [];
    for (const file of names) {
      if (!file.endsWith(".excalidraw")) continue;
      const excalidrawPath = path4.join(dir, file);
      let stat;
      try {
        stat = fs4.statSync(excalidrawPath);
        if (!stat.isFile()) continue;
      } catch {
        continue;
      }
      const id = file.slice(0, -".excalidraw".length);
      if (!id) continue;
      const statePath = path4.join(dir, `${id}-state.json`);
      const planPath = path4.join(dir, `${id}-plan.md`);
      const hasState = fs4.existsSync(statePath);
      const hasPlan = fs4.existsSync(planPath);
      const title = (hasState ? extractStateTitle(statePath) : null) || (hasPlan ? extractPlanTitle(planPath) : null) || fallbackBoardTitle(id);
      entries.push({
        id,
        title,
        updatedAt: stat.mtimeMs,
        hasPlan,
        hasState,
        excalidrawPath,
        statePath,
        planPath
      });
    }
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    return entries.slice(0, limit);
  }
  function listRecentBoards(projectDir, limit = 5) {
    return discoverRecentBoards(projectDir, limit).map(({ id, title, updatedAt, hasPlan, hasState }) => ({
      id,
      title,
      updatedAt,
      hasPlan,
      hasState
    }));
  }
  function rewriteLegacyExcalidraw(rawElements, boardTitle) {
    const active = rawElements.filter(
      (el) => Boolean(el && typeof el === "object" && !el.isDeleted)
    );
    const idMap = /* @__PURE__ */ new Map();
    for (const el of active) {
      if (typeof el.id === "string" && el.id.startsWith("wb:")) {
        idMap.set(el.id, `resumed:${el.id.slice(3)}`);
      }
    }
    const mapId = (v) => typeof v === "string" && idMap.has(v) ? idMap.get(v) : v;
    const rewritten = active.map((el) => {
      const next = { ...el };
      if (typeof next.id === "string") next.id = mapId(next.id);
      if (typeof next.containerId === "string") next.containerId = mapId(next.containerId);
      if (typeof next.frameId === "string") next.frameId = mapId(next.frameId);
      if (Array.isArray(next.boundElements)) {
        next.boundElements = next.boundElements.map((b) => {
          if (b && typeof b === "object") {
            const rec = b;
            return { ...rec, id: mapId(rec.id) };
          }
          return b;
        });
      }
      if (next.startBinding && typeof next.startBinding === "object") {
        const sb = next.startBinding;
        next.startBinding = { ...sb, elementId: mapId(sb.elementId) };
      }
      if (next.endBinding && typeof next.endBinding === "object") {
        const eb = next.endBinding;
        next.endBinding = { ...eb, elementId: mapId(eb.elementId) };
      }
      if (next.customData && typeof next.customData === "object") {
        const cd = { ...next.customData };
        delete cd.wb;
        next.customData = Object.keys(cd).length ? cd : void 0;
      }
      return next;
    });
    const summary = [];
    for (const el of rewritten) {
      if (el.type === "text" && typeof el.text === "string" && el.text.trim()) {
        const id = typeof el.id === "string" ? el.id : `text-${summary.length}`;
        summary.push({ id, desc: `text "${el.text.trim().replace(/\s+/g, " ").slice(0, 80)}"` });
        if (summary.length >= 25) break;
      }
    }
    if (!summary.length) {
      summary.push({ id: "resumed-board", desc: `resumed board "${boardTitle}"` });
    }
    return { elements: rewritten, summary };
  }
  if (!S2.metrics) S2.metrics = new Metrics({ host: hostName, title: S2.title, projectDir: workDir() });
  else if (!(S2.metrics instanceof Metrics)) S2.metrics = Object.assign(new Metrics({ host: hostName, title: S2.title, projectDir: workDir() }), S2.metrics);
  const metrics = S2.metrics;
  const inbox = S2.inbox;
  const transcript = S2.transcript;
  function pushInbox(item) {
    inbox.push(item);
    if (S2.inboxWaiter) {
      const w = S2.inboxWaiter;
      S2.inboxWaiter = null;
      w();
    }
  }
  if (S2.hub && (typeof S2.hub.closeAll !== "function" || typeof S2.hub.closeRelay !== "function")) {
    if (typeof S2.hub.closeAll === "function") {
      S2.hub.closeAll();
    } else {
      S2.hub.closing = true;
      if (S2.hub._relayReconnectTimer) {
        clearTimeout(S2.hub._relayReconnectTimer);
        S2.hub._relayReconnectTimer = null;
      }
      try {
        S2.hub.relayWs?.close();
      } catch {
      }
      for (const ws of S2.hub.clients || []) {
        try {
          ws.close();
        } catch {
        }
      }
      try {
        S2.hub.wss?.close();
      } catch {
      }
      try {
        S2.hub.server?.close();
      } catch {
      }
    }
    S2.hub = null;
  }
  S2.hub ??= new Hub({
    webRoot,
    log,
    getSnapshot: () => S2.handlers.getSnapshot(),
    getMetrics: () => S2.handlers.getMetrics(),
    onApiMetric: (ev) => S2.handlers.onApiMetric(ev),
    onMessage: (msg) => S2.handlers.onMessage(msg),
    onClientChange: (count) => S2.handlers.onClientChange(count)
  });
  const hub = S2.hub;
  hub.getMetrics = () => S2.handlers.getMetrics();
  hub.onApiMetric = (ev) => S2.handlers.onApiMetric(ev);
  hub.onClientChange = (count) => S2.handlers.onClientChange(count);
  S2.sessionActive ??= hub.connected;
  S2.closedReason ??= null;
  S2.closeTimer ??= null;
  const pushMetrics = () => hub.broadcast({ type: "metrics", metrics: metrics.snapshot() });
  function clearCloseTimer() {
    if (S2.closeTimer) {
      clearTimeout(S2.closeTimer);
      S2.closeTimer = null;
    }
  }
  function drainStopItems() {
    let removed = false;
    for (let i = inbox.length - 1; i >= 0; i--) {
      if (inbox[i].cancel || inbox[i].closed) {
        inbox.splice(i, 1);
        removed = true;
      }
    }
    if (removed && inbox.length === 0) S2.cutIn = false;
  }
  let currentBreakdown = null;
  const toolDetail = (name, a = {}) => {
    if (name === "say") return String(a.text || "").slice(0, 50);
    if (name === "connect") return `${String(a.from || "")}->${String(a.to || "")}`;
    if (name === "draw") return a.id ? `${String(a.type)}:${String(a.id)}` : String(a.type || "");
    if (name === "open_board") return String(a.title || (a.fresh ? "fresh" : ""));
    if (name === "new_drawing") return String(a.title || a.id || "");
    if (name === "switch_drawing") return String(a.id || "");
    if (name === "group") return String(a.label || a.id || "");
    if (name === "annotate") return String(a.target || "");
    if (name === "mark") return `${String(a.target || "")}:${String(a.mark || "")}`;
    if (name === "style" || name === "highlight") return Array.isArray(a.ids) ? a.ids.join(",") : "";
    if (name === "focus_view") return Array.isArray(a.ids) ? a.ids.join(",") : String(a.drawing || "active");
    if (name === "set_direction") return a.root ? `${String(a.direction || "TB")}:${String(a.root)}` : String(a.direction || "");
    return String(a.id || a.target || "");
  };
  const DRAW_TOOLS2 = /* @__PURE__ */ new Set([
    "new_drawing",
    "switch_drawing",
    "focus_view",
    "add_component",
    "draw",
    "draw_raw",
    "connect",
    "group",
    "annotate",
    "update",
    "style",
    "move",
    "mark",
    "remove",
    "highlight",
    "set_direction",
    "clear_board"
  ]);
  function reg(name, config, handler) {
    const timedHandler = async (args) => {
      if (DRAW_TOOLS2.has(name)) {
        const stop = consumeStop();
        if (stop) return text(stopMessage(stop));
        if (!hub.connected && (S2.closedReason === "closed" || S2.closedReason === "cancel")) {
          return text(stopMessage(S2.closedReason));
        }
      }
      if (DRAW_TOOLS2.has(name) && (S2.cutIn || inbox.length > 0)) {
        return text("Stopped: the user cut in and is talking over you. Stop drawing and call listen() now to hear their correction.");
      }
      const handle = metrics.onToolStart(name, toolDetail(name, args));
      currentBreakdown = null;
      try {
        return await handler(args);
      } finally {
        metrics.onToolEnd(handle, currentBreakdown);
        currentBreakdown = null;
        pushMetrics();
      }
    };
    defs.set(name, { config, handler: timedHandler });
  }
  S2.handlers = {
    getSnapshot: () => ({
      layout: board.layout(),
      userElements: board.userElements,
      transcript,
      listening: Boolean(S2.listening),
      title: S2.title,
      host: hostName,
      hostProduct,
      recentBoards: listRecentBoards(workDir(), 5),
      metrics: metrics.snapshot()
    }),
    getMetrics: () => metrics.snapshot(),
    onApiMetric(ev) {
      metrics.onApiMetric(ev);
      pushMetrics();
    },
    onMessage(msg) {
      if (msg.type === "user_message" && typeof msg.text === "string" && msg.text.trim()) {
        const userText = msg.text.trim();
        const entry = { who: "user", text: userText, at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: userText, source: msg.source === "voice" ? "voice" : "typed", clientTiming: msg.timing || null });
        pushMetrics();
        if (!S2.listening) {
          S2.cutIn = true;
          hub.interruptPending();
        }
        pushInbox({ text: userText, source: msg.source === "voice" ? "spoke" : "typed" });
      } else if (msg.type === "interrupt") {
        S2.cutIn = true;
        hub.interruptPending();
      } else if (msg.type === "finish") {
        const instruction = typeof msg.instruction === "string" ? msg.instruction.trim() : "";
        const label = instruction ? `Done: ${instruction}` : "(pressed Done)";
        const entry = { who: "user", text: label, at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: label, source: "button" });
        pushMetrics();
        S2.finishInstruction = instruction || null;
        if (!S2.listening) {
          S2.cutIn = true;
          hub.interruptPending();
        }
        pushInbox({ text: label, source: "button", finish: true, ...instruction ? { instruction } : {} });
      } else if (msg.type === "cancel") {
        clearCloseTimer();
        S2.sessionActive = false;
        S2.closedReason = "cancel";
        S2.finishInstruction = null;
        const entry = { who: "user", text: "(cancelled whiteboard)", at: Date.now() };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({ text: "(cancelled whiteboard)", source: "button" });
        pushMetrics();
        S2.cutIn = true;
        pushInbox({ text: "(cancelled whiteboard)", source: "button", cancel: true });
        hub.interruptPending();
        hub.broadcast({ type: "cancelled" });
        setTimeout(focusHost, 400);
      } else if (msg.type === "resume_board" && typeof msg.id === "string") {
        const entry = discoverRecentBoards(workDir(), 20).find((b) => b.id === msg.id);
        if (!entry) return;
        if (!S2.listening) {
          S2.cutIn = true;
          hub.interruptPending();
        }
        let restoredSemantic = false;
        if (entry.hasState) {
          try {
            const parsed = JSON.parse(fs4.readFileSync(entry.statePath, "utf8"));
            if (parsed && parsed.version === 1) {
              board.importState(parsed);
              restoredSemantic = true;
            }
          } catch (err) {
            log(`failed to restore state ${entry.statePath}:`, err instanceof Error ? err.message : String(err));
          }
        }
        if (!restoredSemantic) {
          board.reset();
          try {
            const scene = JSON.parse(fs4.readFileSync(entry.excalidrawPath, "utf8"));
            const rawEls = Array.isArray(scene?.elements) ? scene.elements : [];
            const legacy = rewriteLegacyExcalidraw(rawEls, entry.title);
            board.userElements = legacy.elements;
            board.userSummary = legacy.summary;
          } catch (err) {
            log(`failed to load legacy board ${entry.excalidrawPath}:`, err instanceof Error ? err.message : String(err));
          }
        }
        S2.lastSeenUser = new Map(board.userSummary.map((u) => [u.id, u.desc]));
        S2.viewedDrawing = null;
        S2.userDrawingEvents = [];
        S2.title = entry.title;
        metrics.title = S2.title;
        hub.broadcast({ type: "title", title: S2.title });
        hub.broadcast({ type: "snapshot", ...S2.handlers.getSnapshot() });
        let planExcerpt = "";
        if (entry.hasPlan) {
          try {
            const rawPlan = fs4.readFileSync(entry.planPath, "utf8").trim();
            planExcerpt = rawPlan.length > 2500 ? `${rawPlan.slice(0, 2500)}
\u2026(truncated)` : rawPlan;
          } catch {
          }
        }
        const label = `Resumed "${entry.title}"`;
        const tEntry = { who: "user", text: label, at: Date.now() };
        transcript.push(tEntry);
        hub.broadcast({ type: "transcript", entry: tEntry });
        metrics.onUserMessage({ text: label, source: "button" });
        pushMetrics();
        const promptLines = [
          `The user clicked Resume for the saved board "${entry.title}" (${path4.relative(workDir(), entry.excalidrawPath)}${entry.hasPlan ? `, plan: ${path4.relative(workDir(), entry.planPath)}` : ""}).`,
          restoredSemantic ? `Full editable board state was restored:
${board.summary()}` : `Legacy Excalidraw elements were loaded onto the canvas for the user to see and edit.`,
          ...planExcerpt ? [`Saved plan excerpt:
${planExcerpt}`] : [],
          "Do NOT call open_board(fresh: true) or clear the board \u2014 it is already loaded on screen. Briefly welcome the user back to this board and ask what they would like to revise or explore next."
        ];
        pushInbox({ text: promptLines.join("\n\n"), source: "button" });
      } else if (msg.type === "focus_drawing" && typeof msg.id === "string") {
        S2.viewedDrawing = msg.id === "all" ? null : msg.id;
      } else if (msg.type === "create_drawing" && typeof msg.title === "string") {
        const defaultMainTitle = S2.title && S2.title !== "Whiteboard" ? S2.title : "Overview";
        const created = board.newDrawing({ title: msg.title }, defaultMainTitle);
        S2.viewedDrawing = created.id;
        S2.userDrawingEvents?.push(`User created a new side-by-side drawing "${created.title}" (id: ${created.id}) and switched to it.`);
        const layout = board.layout();
        hub.broadcast({ type: "step", seq: 0, layout });
        hub.broadcast({ type: "focus_drawing", id: created.id });
      } else if (msg.type === "metric" && msg.kind === "speech_done") {
        metrics.onSpeechDone(msg);
        pushMetrics();
      } else if (msg.type === "viewport") {
        updateViewport(msg);
      } else if (msg.type === "user_board") {
        board.userElements = Array.isArray(msg.elements) ? msg.elements : [];
        board.userSummary = Array.isArray(msg.summary) ? msg.summary : [];
        for (const m of msg.moved || []) {
          board.pin(m.id, m.x, m.y);
        }
      } else if (msg.type === "user_annotation") {
        const prompt = typeof msg.prompt === "string" ? msg.prompt.trim() : "";
        const summary = Array.isArray(msg.summary) ? msg.summary.filter((s) => typeof s === "string" && s.trim().length > 0) : [];
        const targets = Array.isArray(msg.targets) ? msg.targets.filter((s) => typeof s === "string" && s.trim().length > 0) : [];
        const drawingIds = Array.isArray(msg.drawingIds) ? msg.drawingIds.filter((s) => typeof s === "string" && s.trim().length > 0) : [];
        const png = typeof msg.png === "string" && msg.png.length > 0 ? msg.png : null;
        if (!prompt && summary.length === 0 && !png) return;
        const entry = {
          who: "user",
          text: prompt || "(annotated the board)",
          at: Date.now(),
          isAnnotation: true
        };
        transcript.push(entry);
        hub.broadcast({ type: "transcript", entry });
        metrics.onUserMessage({
          text: prompt ? `[annotate] ${prompt}` : "[annotate] (visual markup)",
          source: "annotate"
        });
        pushMetrics();
        if (!S2.listening) {
          S2.cutIn = true;
          hub.interruptPending();
        }
        const lines = [
          prompt ? `The user annotated the board by hand and wrote: "${prompt}"` : "The user annotated the board by hand (without an extra text prompt) to show what they want changed."
        ];
        if (drawingIds.length > 0) {
          const dDesc = drawingIds.map((id) => {
            const d = board.drawings.get(id);
            return d ? `"${d.title}" (${d.id})` : id;
          });
          lines.push(`Annotated drawing(s): ${dDesc.join(", ")}`);
        }
        if (targets.length > 0) {
          lines.push(`Board elements touched/referenced by annotations: ${targets.join(", ")}`);
        }
        if (summary.length > 0) {
          lines.push(`Annotation strokes/marks:
- ${summary.join("\n- ")}`);
        }
        if (png) {
          lines.push(
            "Inspect the attached annotated screenshot closely (look for colored freehand circles, cross-outs, arrows, sketches, or handwritten notes), briefly acknowledge what you see, and revise the board accordingly. (The user's temporary markup clears automatically when you draw.)"
          );
        }
        pushInbox({
          text: lines.join("\n\n"),
          source: "annotate",
          image: png ? { data: png, mimeType: "image/png" } : null
        });
      }
    },
    onClientChange(count) {
      if (count > 0) {
        clearCloseTimer();
        S2.sessionActive = true;
        S2.closedReason = null;
        drainStopItems();
        return;
      }
      if (!S2.sessionActive) return;
      clearCloseTimer();
      const fire = () => {
        S2.closeTimer = null;
        if (hub.connected || !S2.sessionActive) return;
        S2.sessionActive = false;
        S2.closedReason = "closed";
        const entry = { who: "user", text: "(closed whiteboard)", at: Date.now() };
        transcript.push(entry);
        metrics.onUserMessage({ text: "(closed whiteboard)", source: "tab" });
        pushMetrics();
        S2.cutIn = true;
        pushInbox({ text: "(closed whiteboard)", source: "tab", closed: true });
        hub.interruptPending();
      };
      if (closeGraceMs === 0) fire();
      else S2.closeTimer = setTimeout(fire, closeGraceMs);
    }
  };
  function focusHost() {
    if (process.env.WHITEBOARD_NO_OPEN || process.platform !== "darwin") return;
    const bundle = process.env.__CFBundleIdentifier;
    const termProgram = process.env.TERM_PROGRAM || "";
    const appMap = {
      Apple_Terminal: "Terminal",
      "iTerm.app": "iTerm",
      vscode: "Visual Studio Code",
      WezTerm: "WezTerm",
      ghostty: "Ghostty"
    };
    const app = appMap[termProgram];
    const args = bundle ? ["-b", bundle] : app ? ["-a", app] : null;
    if (!args) return;
    try {
      const child = spawn("open", args, { stdio: "ignore", detached: true });
      child.on("error", () => {
      });
      child.unref();
    } catch {
    }
  }
  function openBrowser(url) {
    if (process.env.WHITEBOARD_NO_OPEN) return false;
    const [cmd, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
    try {
      const child = spawn(cmd, args, { stdio: "ignore", detached: true });
      child.on("error", () => {
      });
      child.unref();
      return true;
    } catch {
      return false;
    }
  }
  const text = (t) => ({ content: [{ type: "text", text: t }] });
  const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });
  function noPageHint(res) {
    return res.noPage ? ` (No board tab is open, so nothing was shown. Ask the user to open ${hub.url} or call open_board.)` : "";
  }
  const CUT_IN = " The user has started talking over you, so stop here and call listen() now to hear them.";
  const CANCELLED_MSG = "The user cancelled the whiteboard session and returned to the chat without saving a plan. Do not call say(), finish_plan(), or listen(). Stop using whiteboard tools and respond briefly in the chat to continue normally.";
  const CLOSED_MSG = "The user closed the whiteboard tab, so the whiteboard session has ended without saving a plan. Do not call say(), finish_plan(), listen(), or open_board() again unless the user asks. Stop using whiteboard tools and reply briefly in the chat to continue normally.";
  function consumeStop() {
    if (inbox.some((m) => m.cancel)) {
      inbox.length = 0;
      S2.cutIn = false;
      return "cancel";
    }
    if (inbox.some((m) => m.closed)) {
      inbox.length = 0;
      S2.cutIn = false;
      return "closed";
    }
    return null;
  }
  function stopMessage(kind) {
    return kind === "cancel" ? CANCELLED_MSG : CLOSED_MSG;
  }
  async function drawStep(note, computeMs = 0) {
    await hub.start();
    const layoutT0 = Date.now();
    const layout = board.layout();
    const layoutMs = Date.now() - layoutT0;
    const ackT0 = Date.now();
    const res = await hub.request({ type: "step", layout }, 12e4);
    const pageAckMs = Date.now() - ackT0;
    if (res.viewport) updateViewport(res.viewport);
    currentBreakdown = {
      computeMs: computeMs + layoutMs,
      layoutMs,
      pageAckMs,
      ...res.timing || {}
    };
    const stop = consumeStop();
    if (stop) return text(stopMessage(stop));
    const rep = board.viewportReport();
    let spaceHint = "";
    if (rep && rep.crowded && rep.elementCount >= 3) {
      const fitPct = Math.round(rep.fitZoom * 100);
      const advice = rep.tooWide ? 'Try set_direction("TB"), branching around a core box instead of a long chain, splitting details into new_drawing, or zooming in with focus_view.' : rep.tooTall ? "Try splitting deeper details into a side-by-side new_drawing, or zooming in on a section with focus_view." : "Try shorter labels, splitting details into a side-by-side new_drawing, or zooming in on a section with focus_view.";
      spaceHint = `
[Space note: Active drawing is ${rep.drawingW}\xD7${rep.drawingH} px vs ${rep.viewportW}\xD7${rep.viewportH} px viewport (fit zoom ${fitPct}%). ${advice}]`;
    }
    return text(`${note}${noPageHint(res)}${res.interrupted || S2.cutIn ? CUT_IN : ""}${spaceHint}`);
  }
  function guard(fn2) {
    return async (args) => {
      try {
        return await fn2(args);
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
    };
  }
  const kindList = Object.keys(KINDS).join(", ");
  const colorNames = Object.keys(COLORS).join(", ");
  const color = z.string().describe(`A colour name (${colorNames}) or a hex like #1971c2`);
  const look = z.object({
    color: color.optional().describe("Shorthand: sets the stroke and a matching light fill"),
    stroke_color: color.optional(),
    background_color: z.string().optional().describe("Fill colour: a colour name, hex, or 'none'"),
    fill: z.enum(["hachure", "cross-hatch", "solid", "zigzag"]).optional(),
    stroke_width: z.union([z.enum(["thin", "bold", "extra"]), z.number()]).optional(),
    stroke_style: z.enum(["solid", "dashed", "dotted"]).optional(),
    sloppiness: z.enum(["architect", "artist", "cartoonist"]).optional().describe("architect = neat lines, cartoonist = very rough"),
    edges: z.enum(["sharp", "round"]).optional(),
    opacity: z.number().min(0).max(100).optional(),
    font: z.enum(["hand", "normal", "heading", "code"]).optional(),
    font_size: z.union([z.enum(["small", "medium", "large", "xl"]), z.number()]).optional(),
    text_align: z.enum(["left", "center", "right"]).optional(),
    text_color: color.optional(),
    start_arrowhead: z.enum(["none", "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"]).optional(),
    end_arrowhead: z.enum(["none", "arrow", "bar", "dot", "circle", "circle_outline", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"]).optional(),
    link: z.string().optional().describe("A URL or internal drawing link like '#drawing:<drawing_id>' to navigate to another drawing when clicked"),
    locked: z.boolean().optional()
  }).optional().describe("Style, like the editor's properties panel. Only set what you want to change.");
  const place = z.object({
    relative_to: z.string().describe("Id of anything on the board: a box, item, group, note or arrow"),
    side: z.enum(SIDES).optional().describe("below (default), above, left, right, inside (a group or box), or over (on top of it)"),
    align: z.enum(["start", "center", "end"]).optional().describe("Line up with the anchor's left/top edge (start), centre, or right/bottom edge (end)"),
    gap: z.number().optional().describe("Space between them in pixels (default about 16-20)")
  }).optional().describe("Where to put it, relative to something already on the board. Things placed on a box's side move with that box.");
  async function loadImage(src) {
    let buf;
    let mime;
    if (/^data:/.test(src)) {
      const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/s.exec(src);
      if (!m) throw new Error("Bad data: URL.");
      mime = m[1];
      buf = /;base64/i.test(m[2]) ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]));
    } else if (/^https?:\/\//.test(src)) {
      const res = await fetch(src);
      if (!res.ok) throw new Error(`Could not download the image (${res.status}).`);
      mime = (res.headers.get("content-type") || "").split(";")[0];
      buf = Buffer.from(await res.arrayBuffer());
    } else {
      const p = path4.resolve(workDir(), src.replace(/^~(?=\/)/, process.env.HOME || "~"));
      buf = fs4.readFileSync(p);
      const ext = path4.extname(p).toLowerCase();
      const mimeMap = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".svg": "image/svg+xml",
        ".webp": "image/webp"
      };
      mime = mimeMap[ext];
    }
    if (buf.length > 4 * 1024 * 1024) throw new Error("That image is over 4 MB; use a smaller one.");
    if (!mime || !mime.startsWith("image/")) {
      if (buf[0] === 137 && buf[1] === 80) mime = "image/png";
      else if (buf[0] === 255 && buf[1] === 216) mime = "image/jpeg";
      else if (buf.subarray(0, 3).toString() === "GIF") mime = "image/gif";
      else if (/<svg/i.test(buf.subarray(0, 500).toString())) mime = "image/svg+xml";
      else throw new Error("That file doesn't look like an image.");
    }
    let w = 0;
    let h = 0;
    if (mime === "image/png") {
      w = buf.readUInt32BE(16);
      h = buf.readUInt32BE(20);
    } else if (mime === "image/gif") {
      w = buf.readUInt16LE(6);
      h = buf.readUInt16LE(8);
    } else if (mime === "image/jpeg") {
      for (let i = 2; i < buf.length - 9; ) {
        if (buf[i] !== 255) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker)) {
          h = buf.readUInt16BE(i + 5);
          w = buf.readUInt16BE(i + 7);
          break;
        }
        i += 2 + len;
      }
    } else if (mime === "image/svg+xml") {
      const t = buf.toString();
      const vb = /viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(t);
      if (vb) {
        w = +vb[1];
        h = +vb[2];
      }
    }
    const id = crypto3.createHash("sha1").update(buf).digest("hex");
    return { id, mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}`, aspect: w && h ? w / h : 1 };
  }
  reg(
    "open_board",
    {
      description: "Start the whiteboard and open it in the user's browser. Call this once at the start of a whiteboard session.",
      inputSchema: {
        title: z.string().optional().describe("Short title for the session, shown at the top of the page"),
        fresh: z.boolean().optional().describe("Clear the board and the chat first (default false)"),
        project_dir: z.string().optional().describe("Absolute path to the user's current project/workspace directory, used when saving the board and plan (defaults to the server's working directory)"),
        mode: z.enum(["local", "cloud"]).optional().describe("Where to host the board: 'local' serves the local build on localhost, 'cloud' uses the cloud relay (skiss.dev or url). Omit to keep current/default mode."),
        url: z.string().optional().describe("Custom cloud relay base URL when mode is 'cloud' (e.g. 'http://localhost:8080' or 'https://skiss.dev')")
      }
    },
    guard(async ({ title: newTitle, fresh, project_dir, mode, url: cloudUrl }) => {
      clearCloseTimer();
      S2.closedReason = null;
      drainStopItems();
      const prevUrl = hub.url;
      const url = await hub.start({ retryRelay: Boolean(fresh) || !hub.connected, mode, url: cloudUrl });
      if (prevUrl && url && prevUrl !== url) S2.sessionActive = false;
      if (project_dir && project_dir.trim()) {
        S2.projectDir = resolveDir(project_dir.trim());
        metrics.setProjectDir(S2.projectDir);
      }
      if (fresh) {
        board.reset();
        board.viewport = S2.viewport ?? null;
        transcript.length = 0;
        inbox.length = 0;
        S2.cutIn = false;
        S2.lastSeenUser = /* @__PURE__ */ new Map();
        S2.viewedDrawing = null;
        S2.userDrawingEvents = [];
        S2.finishInstruction = null;
        S2.title = newTitle || "Whiteboard";
        board.defaultDrawingTitle = S2.title !== "Whiteboard" ? S2.title : "Overview";
        metrics.reset({ title: S2.title, host: hostName, projectDir: workDir() });
        hub.broadcast({ type: "snapshot", ...S2.handlers.getSnapshot() });
      } else if (newTitle) {
        S2.title = newTitle;
        board.defaultDrawingTitle = newTitle;
        metrics.title = S2.title;
        if (board.drawings.size === 1 && board.drawings.has("main")) {
          const main = board.drawings.get("main");
          if (!main.explicit && main.title === "Overview") main.title = newTitle;
        }
        hub.broadcast({ type: "title", title: S2.title });
      }
      const opened = hub.connected ? "already open" : url && openBrowser(url) ? "opening in the browser" : "could not open a browser";
      for (let i = 0; i < 40 && !hub.connected; i++) await new Promise((r) => setTimeout(r, 250));
      if (hub.connected) S2.sessionActive = true;
      else if (fresh) S2.sessionActive = false;
      if (hub.connected && !S2.viewport) {
        for (let i = 0; i < 6 && !S2.viewport; i++) await new Promise((r) => setTimeout(r, 50));
      }
      const recent = listRecentBoards(workDir(), 3);
      const recentHint = recent.length ? `
Recent saved boards in whiteboard/: ${recent.map((b) => `"${b.title}"`).join(", ")} (the user can also click Resume on the board).` : "";
      const vpHint = S2.viewport ? `
Canvas viewport: ${S2.viewport.width}\xD7${S2.viewport.height} px (keep drawings compact so text stays readable without zooming far out).` : "";
      return text(
        `Whiteboard at ${url} (${opened}; ${hub.connected ? "page connected" : "page not connected yet"}).${vpHint}${recentHint}
Tell the user the URL in case the tab did not open. Then greet them with say() and call listen().`
      );
    })
  );
  reg(
    "say",
    {
      description: "Say one short spoken sentence to the user, out loud in a natural voice (and as a caption in the board's chat). It returns as soon as you start speaking, so call the drawing tool for what you are saying right away: the pen draws while you talk, like at a real whiteboard. The next say() waits for this one to finish. Plain conversational text only: no markdown, no lists.",
      inputSchema: { text: z.string().describe("What to say, as you would say it out loud") }
    },
    guard(async ({ text: t }) => {
      await hub.start();
      const preStop = consumeStop();
      if (preStop) return text(stopMessage(preStop));
      if (!hub.connected && (S2.closedReason === "closed" || S2.closedReason === "cancel")) {
        return text(stopMessage(S2.closedReason));
      }
      if (S2.cutIn || inbox.length > 0) return text("Not said: the user cut in and is talking over you. Call listen() now to hear them.");
      const activeD = board.drawings.get(board.activeDrawing);
      const entry = {
        who: "claude",
        text: t,
        at: Date.now(),
        ...activeD && board.drawings.size > 0 ? { drawingId: activeD.id, drawingTitle: activeD.title } : {}
      };
      transcript.push(entry);
      const ackT0 = Date.now();
      const res = await hub.request({ type: "say", entry }, 6e4);
      currentBreakdown = { pageAckMs: Date.now() - ackT0, ...res.timing || {} };
      const postStop = consumeStop();
      if (postStop) return text(stopMessage(postStop));
      if (res.interrupted || S2.cutIn) return text("The user cut in while you were talking. Call listen() now to hear them.");
      if (inbox.length) return text(`Said.${noPageHint(res)} The user has sent a message meanwhile; call listen() to read it.`);
      return text(`Saying it.${noPageHint(res)}`);
    })
  );
  reg(
    "listen",
    {
      description: "Wait for the user's next message (spoken with push-to-talk or typed in the board's chat box), hand-drawn board annotations (annotated screenshot + spatial summary + optional prompt), and any changes they drew on the board since the last listen(). Spoken messages come from speech-to-text, so read past small transcription errors. Blocks until they send something. Returns immediately if the user cancels or closes the whiteboard tab. Call it whenever it is the user's turn.",
      inputSchema: {
        timeout_seconds: z.number().int().min(5).max(1800).optional().describe("Give up waiting after this long (default 600, or 120 in Antigravity)")
      }
    },
    guard(async ({ timeout_seconds = defaultListenTimeout }) => {
      await hub.start();
      const immediateStop = consumeStop();
      if (immediateStop) {
        metrics.onListenReturned({ waitedMs: 0, coalesceMs: 0, hadUserMsg: true });
        return text(stopMessage(immediateStop));
      }
      if (!hub.connected && inbox.length === 0 && (S2.closedReason === "closed" || S2.closedReason === "cancel")) {
        return text(stopMessage(S2.closedReason));
      }
      const hadPending = inbox.length > 0;
      let waitedMs = 0;
      if (!hadPending) {
        metrics.onListenWaiting();
        pushMetrics();
        const waitT0 = Date.now();
        S2.listening = true;
        hub.broadcast({ type: "listening", on: true });
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            S2.inboxWaiter = null;
            resolve();
          }, timeout_seconds * 1e3);
          S2.inboxWaiter = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        waitedMs = Date.now() - waitT0;
        S2.listening = false;
        hub.broadcast({ type: "listening", on: false });
      }
      const hasStop = inbox.some((m) => m.cancel || m.closed);
      const coalesceT0 = Date.now();
      if (!hasStop) await new Promise((r) => setTimeout(r, hadPending ? 150 : 400));
      const coalesceMs = Date.now() - coalesceT0;
      S2.cutIn = false;
      const parts = [];
      const images = [];
      const msgs = inbox.splice(0);
      if (msgs.some((m) => m.cancel)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(CANCELLED_MSG);
      }
      if (msgs.some((m) => m.closed)) {
        metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: true });
        return text(CLOSED_MSG);
      }
      if (msgs.length > 0) hub.broadcast({ type: "turn_started" });
      metrics.onListenReturned({ waitedMs, coalesceMs, hadUserMsg: msgs.length > 0 });
      for (const m of msgs) {
        if (m.image) images.push(m.image);
        if (!m.finish) {
          parts.push(m.source === "annotate" ? m.text : `User (${m.source || "typed"}): ${m.text}`);
        }
      }
      const finishMsg = msgs.find((m) => m.finish);
      if (finishMsg?.instruction) {
        parts.push(
          `The user finished the whiteboard session with this instruction for what to do next:
"${finishMsg.instruction}"

Wrap up the whiteboard now: say() a one-sentence closing remark, then call finish_plan() with the written summary/plan from the board. Don't ask more questions on the whiteboard first. Once finish_plan() completes, follow the user's instruction above in the main conversation.`
        );
      } else if (finishMsg) {
        parts.push(
          "The user pressed Done to finish the whiteboard session. Wrap up now: say() a one-sentence recap, then call finish_plan() with the full written plan. Don't ask more questions first."
        );
      }
      const now = new Map(board.userSummary.map((u) => [u.id, u.desc]));
      const lastSeen = S2.lastSeenUser;
      const added = [...now].filter(([id]) => !lastSeen.has(id)).map(([, d]) => `added ${d}`);
      const changed = [...now].filter(([id, d]) => lastSeen.has(id) && lastSeen.get(id) !== d).map(([, d]) => `changed to ${d}`);
      const removed = [...lastSeen].filter(([id]) => !now.has(id)).map(([, d]) => `removed ${d}`);
      S2.lastSeenUser = now;
      const boardChanges = [...added, ...changed, ...removed];
      if (boardChanges.length) parts.push(`User's board changes:
- ${boardChanges.join("\n- ")}`);
      if (S2.userDrawingEvents?.length) {
        const events = S2.userDrawingEvents.splice(0);
        parts.push(`Drawing workspace changes:
- ${events.join("\n- ")}`);
      }
      if (!parts.length && images.length === 0) return text("No reply yet. The user may be thinking or away; call listen() again to keep waiting.");
      const content = [{ type: "text", text: parts.join("\n\n") }];
      for (const img of images) {
        content.push({ type: "image", data: img.data, mimeType: img.mimeType });
      }
      return { content };
    })
  );
  reg(
    "new_drawing",
    {
      description: "Create a new independent side-by-side drawing on the whiteboard (with its own title, layout direction, and coordinate space), switch to it, and optionally attach a clickable navigation link from an existing element.",
      inputSchema: {
        title: z.string().describe("Short title for the new drawing (e.g. 'Auth flow' or 'Data model')"),
        id: z.string().optional().describe("Optional short stable id (defaults to a slug of title)"),
        direction: z.enum(["LR", "TB", "RL", "BT"]).optional().describe("Layout direction for this drawing (default LR)"),
        link_from: z.string().optional().describe("Optional id of an existing element to attach a clickable '#drawing:<id>' jump link onto")
      }
    },
    guard(async (args) => {
      const defaultMainTitle = S2.title && S2.title !== "Whiteboard" ? S2.title : "Overview";
      const res = board.newDrawing(args, defaultMainTitle);
      S2.viewedDrawing = res.id;
      const stepRes = await drawStep(
        `Created side-by-side drawing "${res.title}" (id: ${res.id})${res.linkedFrom ? ` and linked from ${res.linkedFrom}` : ""}.`
      );
      hub.broadcast({ type: "focus_drawing", id: res.id });
      return stepRes;
    })
  );
  reg(
    "switch_drawing",
    {
      description: "Switch the active drawing to an existing side-by-side drawing, optionally renaming it or panning the view to it.",
      inputSchema: {
        id: z.string().describe("Id or title of the drawing to switch to"),
        title: z.string().optional().describe("Optional new title for that drawing"),
        focus: z.boolean().optional().describe("Pan/zoom the user's view to this drawing (default true)")
      }
    },
    guard(async ({ id, title, focus = true }) => {
      const res = board.switchDrawing({ id, title });
      if (focus) S2.viewedDrawing = res.id;
      const stepRes = await drawStep(`Switched to drawing "${res.title}" (${res.id}).`);
      if (focus) hub.broadcast({ type: "focus_drawing", id: res.id });
      return stepRes;
    })
  );
  reg(
    "add_component",
    {
      description: `Draw one box on the board, such as a service, database or client (and optionally wire it to existing boxes in the same step). Layout is automatic: it puts core boxes in the middle, routes arrows around each other and places notes beside their box. Kinds: ${kindList}. Re-using an id updates that box.`,
      inputSchema: {
        id: z.string().describe("Short stable id, such as 'api' or 'orders-db'"),
        label: z.string().describe("Text in the box. Keep it to a few words; use \\n for a second line"),
        kind: z.enum(KIND_NAMES).optional().describe("Shape and color (default service)"),
        near: z.string().optional().describe("Id of a component this one belongs next to, if it is not connected to anything yet"),
        importance: z.enum(["core", "normal", "detail"]).optional().describe(
          "core: the one or two boxes the whole design hangs on; drawn bigger and kept in the middle. detail: a minor helper, drawn smaller. Default normal (an existing box keeps its importance)."
        ),
        icon: z.string().optional().describe(`A small picture above the label: a name (${Object.keys(ICONS).slice(0, 24).join(", ")}, ...) or any emoji`),
        place: place.describe("Pin this box at a spot relative to another thing instead of letting the layout choose"),
        look,
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing)"),
        connections: z.array(
          z.object({
            from: z.string().optional().describe("Source id (omit to connect FROM this new component)"),
            to: z.string().optional().describe("Target id (omit to connect TO this new component)"),
            label: z.string().optional().describe("A word or two on the arrow"),
            style: z.enum(["solid", "dashed"]).optional(),
            look
          })
        ).optional().describe("Connect this component in the same draw step so it lands directly in its final position without jumping (pass 'to' for an arrow from this box, or 'from' for an arrow into this box)")
      }
    },
    guard(async (args) => {
      const { id, existed, renamedFrom, connectedEdges } = board.addComponent(args);
      const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
      const edgeHint = connectedEdges?.length ? ` and connected (${connectedEdges.join(", ")})` : "";
      return drawStep(`${existed ? "Updated" : "Drew"} ${id}${renameHint}${edgeHint}.`);
    })
  );
  reg(
    "draw",
    {
      description: "Draw anything else you would draw on a whiteboard, placed where you say: text (a heading, a label, a sentence), list (bullet points, e.g. the events a box handles, under that box), sticky (a sticky note), rectangle / ellipse / diamond (a plain shape, optionally with text inside), icon (a little picture: user, cloud, database, lock, ...), line / arrow (a free line or arrow from points), freedraw (a pencil stroke from points), or image (a picture from a file path or URL). Use place to put it below/above/left/right of, inside, or over anything already on the board. Re-using an id redraws that item. Everything you draw can be connected, grouped, marked, moved, styled and erased by id.",
      inputSchema: {
        type: z.enum(ITEM_TYPES).describe("What to draw"),
        id: z.string().optional().describe("Short stable id; made up from the text if left out"),
        text: z.string().optional().describe("The text: for text and sticky, the words; for shapes, the label inside; for icon, a caption under it"),
        title: z.string().optional().describe("For a list: a heading line above the bullets"),
        items: z.array(z.string()).optional().describe("For a list: one entry per bullet"),
        icon: z.string().optional().describe("For icon (or a picture inside a shape): a name like user, cloud, database, server, lock, phone, or any emoji"),
        points: z.array(z.array(z.number())).optional().describe("For line, arrow, freedraw: [x, y] points in pixels, relative to each other (e.g. [[0,0],[120,0],[120,60]])"),
        width: z.number().optional().describe("Size in pixels, for shapes, images or a straight line (optional)"),
        height: z.number().optional(),
        src: z.string().optional().describe("For image: a local file path, an http(s) URL or a data: URL"),
        place,
        look,
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing or anchor's drawing)")
      }
    },
    guard(async (args) => {
      const file = args.type === "image" && args.src ? await loadImage(args.src) : null;
      const { id, existed, renamedFrom } = board.drawItem(args, () => file);
      const renameHint = renamedFrom ? ` (scoped from "${renamedFrom}" to avoid colliding with another drawing)` : "";
      return drawStep(`${existed ? "Redrew" : "Drew"} ${args.type} ${id}${renameHint}.`);
    })
  );
  reg(
    "draw_raw",
    {
      description: "Fallback for anything the other tools can't express: add raw Excalidraw elements (rectangle, ellipse, diamond, text, arrow, line, freedraw, frame) with exact coordinates, relative to the top-left corner of relative_to (or absolute if left out). Each element is an Excalidraw element skeleton, e.g. {type:'rectangle', x:0, y:0, width:120, height:60, strokeColor:'#1971c2', backgroundColor:'#a5d8ff', label:{text:'Hi'}} or {type:'arrow', x:0, y:0, points:[[0,0],[100,40]]} or {type:'frame', children:[0,1], name:'Lane'} (children are indexes into this list). The whole set gets one id.",
      inputSchema: {
        id: z.string().optional(),
        elements: z.array(z.record(z.string(), z.any())).min(1),
        relative_to: z.string().optional(),
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing or anchor's drawing)")
      }
    },
    guard(async (args) => {
      const { id } = board.drawRaw(args);
      return drawStep(`Drew ${args.elements.length} raw element(s) as ${id}.`);
    })
  );
  reg(
    "connect",
    {
      description: "Draw an arrow from one thing to another (boxes, drawn items or notes).",
      inputSchema: {
        from: z.string(),
        to: z.string(),
        label: z.string().optional().describe("A word or two on the arrow, such as 'HTTPS' or 'writes'"),
        style: z.enum(["solid", "dashed"]).optional().describe("dashed for async, optional or proposed flows"),
        look: look.describe("Style: colour, arrowheads (e.g. start_arrowhead 'arrow' for two-way, crowfoot for data models), stroke")
      }
    },
    guard(async (args) => {
      const { id } = board.connect(args);
      return drawStep(`Connected (${id}).`);
    })
  );
  reg(
    "group",
    {
      description: "Draw a labelled frame around related things, such as 'Region A', 'Browser', a swimlane or 'Write path'. Calling it again with the same id changes its members.",
      inputSchema: {
        id: z.string().optional(),
        label: z.string(),
        members: z.array(z.string()).min(1).describe("Ids of boxes or drawn items inside the frame"),
        look
      }
    },
    guard(async (args) => {
      const { id } = board.group(args);
      return drawStep(`Grouped as ${id}.`);
    })
  );
  reg(
    "annotate",
    {
      description: 'Stick a short note next to anything on the board: a tradeoff, an open question, or a number. One line, or a few bullet lines each starting with "- ". Without side it goes in the best free spot nearby; with side it goes exactly there.',
      inputSchema: {
        target: z.string().describe("Id of the thing it is about"),
        text: z.string().describe("One short sentence"),
        side: z.enum(["below", "above", "left", "right"]).optional()
      }
    },
    guard(async (args) => {
      const { id } = board.annotate(args);
      return drawStep(`Added note ${id}.`);
    })
  );
  reg(
    "update",
    {
      description: "Change the words, kind, importance or icon of something on the board (component, item, group, note or arrow id).",
      inputSchema: {
        id: z.string(),
        label: z.string().optional(),
        text: z.string().optional(),
        title: z.string().optional(),
        items: z.array(z.string()).optional().describe("For a list: the new bullets"),
        kind: z.enum(KIND_NAMES).optional(),
        importance: z.enum(["core", "normal", "detail"]).optional().describe("For a component: core boxes are bigger and central, detail boxes smaller"),
        icon: z.string().optional()
      }
    },
    guard(async (args) => {
      board.update(args);
      return drawStep(`Updated ${args.id}.`);
    })
  );
  reg(
    "style",
    {
      description: "Restyle things already on the board, like the editor's properties panel: colours, fill, stroke width and style, sloppiness, sharp or round edges, opacity, font, font size, text alignment, arrowheads, link, lock. Also bring to front or send to back. Set a field to null to reset it.",
      inputSchema: {
        ids: z.array(z.string()).min(1),
        look,
        layer: z.enum(["front", "back"]).optional().describe("Bring to front or send to back")
      }
    },
    guard(async ({ ids, look: lk, layer }) => {
      for (const id of ids) board.restyle(id, { ...lk || {}, ...layer ? { layer } : {} });
      return drawStep(`Restyled ${ids.join(", ")}.`);
    })
  );
  reg(
    "move",
    {
      description: "Move something to a spot relative to something else: below, above, left or right of it, inside it, or over it, lined up at its start, centre or end. Use it to align things or rearrange the drawing the way the user asks. Things placed on a box's side move with that box.",
      inputSchema: {
        id: z.string().describe("What to move"),
        relative_to: z.string().describe("What to put it next to"),
        side: z.enum(SIDES).optional(),
        align: z.enum(["start", "center", "end"]).optional(),
        gap: z.number().optional()
      }
    },
    guard(async (args) => {
      board.move(args);
      return drawStep(`Moved ${args.id}.`);
    })
  );
  reg(
    "mark",
    {
      description: "Mark something already drawn, the way you'd mark a whiteboard: circle it, strike it through, cross it out, underline it, or put a check, star or question mark on it. 'clear' removes its marks.",
      inputSchema: {
        target: z.string(),
        mark: z.enum(["circle", "strike", "cross", "underline", "check", "star", "question", "clear"]),
        color: z.string().optional()
      }
    },
    guard(async (args) => {
      board.mark(args);
      return drawStep(args.mark === "clear" ? `Cleared marks on ${args.target}.` : `Marked ${args.target} (${args.mark}).`);
    })
  );
  reg(
    "remove",
    {
      description: "Erase anything from the board (the eraser): a box, item, arrow, group, note or mark. Erasing a box also erases its arrows, notes and marks.",
      inputSchema: { id: z.string() }
    },
    guard(async ({ id }) => {
      board.remove(id);
      return drawStep(`Erased ${id}.`);
    })
  );
  reg(
    "highlight",
    {
      description: "Point at part of the board while you talk about it. Pass an empty list to clear.",
      inputSchema: { ids: z.array(z.string()) }
    },
    guard(async ({ ids }) => {
      board.highlights = new Set(ids.map((s) => board.resolve(s) || s.toLowerCase()));
      return drawStep(ids.length ? `Highlighted ${ids.join(", ")}.` : "Cleared highlights.");
    })
  );
  reg(
    "focus_view",
    {
      description: "Pan or zoom the user's viewport to frame specific components/items, a drawing, or 'all' drawings side by side. Use this to zoom in on a region while discussing it or step back to show the full picture.",
      inputSchema: {
        ids: z.array(z.string()).optional().describe("Ids of components, items, groups, or notes to zoom into"),
        drawing: z.string().optional().describe("Drawing id or title to frame, or 'all' to zoom out and show all side-by-side drawings"),
        zoom: z.number().min(0.2).max(2).optional().describe("Optional explicit zoom level (e.g. 1.0 for 100%)")
      }
    },
    guard(async ({ ids, drawing, zoom }) => {
      await hub.start();
      const layout = board.lastLayout || board.layout();
      if (drawing === "all") {
        const res2 = await hub.request({ type: "focus_view", all: true, zoom }, 3e4);
        if (res2.viewport) updateViewport(res2.viewport);
        const stop2 = consumeStop();
        if (stop2) return text(stopMessage(stop2));
        const zoomPct2 = S2.viewport ? ` (${Math.round(S2.viewport.zoom * 100)}% zoom)` : "";
        return text(`Zoomed out to show all drawings${zoomPct2}.${noPageHint(res2)}${res2.interrupted || S2.cutIn ? CUT_IN : ""}`);
      }
      if (ids && ids.length > 0) {
        const rectById = /* @__PURE__ */ new Map();
        for (const c of layout.components) rectById.set(c.id, { x: c.x, y: c.y, w: c.w, h: c.h });
        for (const it2 of layout.items) rectById.set(it2.id, { x: it2.x, y: it2.y, w: it2.w, h: it2.h });
        for (const g of layout.groups) rectById.set(g.id, { x: g.x, y: g.y, w: g.w, h: g.h });
        for (const n of layout.notes) rectById.set(n.id, { x: n.x, y: n.y, w: n.w, h: n.h });
        const matched = [];
        for (const raw of ids) {
          const resolved = board.resolve(raw, board.activeDrawing) || raw;
          const r = rectById.get(resolved) || rectById.get(raw);
          if (r) matched.push(r);
        }
        if (!matched.length) {
          throw new Error(`None of [${ids.join(", ")}] matched anything on the board. Call read_board to see ids.`);
        }
        const minX = Math.min(...matched.map((r) => r.x));
        const minY = Math.min(...matched.map((r) => r.y));
        const maxX = Math.max(...matched.map((r) => r.x + r.w));
        const maxY = Math.max(...matched.map((r) => r.y + r.h));
        const bounds2 = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        const res2 = await hub.request({ type: "focus_view", bounds: bounds2, zoom, minZoom: 0.78, maxZoom: 1.15 }, 3e4);
        if (res2.viewport) updateViewport(res2.viewport);
        const stop2 = consumeStop();
        if (stop2) return text(stopMessage(stop2));
        const zoomPct2 = S2.viewport ? ` (${Math.round(S2.viewport.zoom * 100)}% zoom)` : "";
        return text(`Focused view on ${ids.join(", ")}${zoomPct2}.${noPageHint(res2)}${res2.interrupted || S2.cutIn ? CUT_IN : ""}`);
      }
      const targetDrawing = drawing ? board.resolveDrawing(drawing) : board.drawings.get(board.activeDrawing);
      const d = targetDrawing ? layout.drawings.find((x) => x.id === targetDrawing.id) : layout.drawings[0];
      if (!d || d.elementCount === 0) {
        throw new Error(drawing ? `Drawing "${drawing}" not found or empty.` : "Nothing on the board to focus on yet.");
      }
      const bounds = { x: d.x, y: d.y, w: d.w, h: d.h };
      const res = await hub.request({ type: "focus_view", bounds, zoom, minZoom: 0.78, maxZoom: 1 }, 3e4);
      if (res.viewport) updateViewport(res.viewport);
      const stop = consumeStop();
      if (stop) return text(stopMessage(stop));
      const zoomPct = S2.viewport ? ` (${Math.round(S2.viewport.zoom * 100)}% zoom)` : "";
      return text(`Focused view on drawing "${d.title}"${zoomPct}.${noPageHint(res)}${res.interrupted || S2.cutIn ? CUT_IN : ""}`);
    })
  );
  reg(
    "set_direction",
    {
      description: "Re-lay out the active (or specified) drawing. direction: LR (left to right, default), TB (top to bottom), RL or BT. Give root to draw it as a tree: that box on top (for TB) and everything else hanging below it level by level, evenly spaced, whichever way the arrows point. Pass root: '' to go back to a flow. Use reset_positions when the user asks to redraw or tidy up, so boxes you or they moved by hand rejoin the layout.",
      inputSchema: {
        direction: z.enum(["LR", "TB", "RL", "BT"]).optional(),
        root: z.string().optional().describe("Id of the box at the top of the tree; '' to stop drawing it as a tree"),
        reset_positions: z.boolean().optional().describe("Forget manual placements and drags so the layout places everything afresh"),
        drawing: z.string().optional().describe("Optional drawing id (defaults to the active drawing)")
      }
    },
    guard(async (args) => {
      board.setLayout(args);
      const mode = board.root ? `a ${board.direction} tree from ${board.root}` : board.direction;
      return drawStep(`Layout is now ${mode}.

${board.summary(S2.viewedDrawing)}`);
    })
  );
  reg(
    "read_board",
    {
      description: "Get a text summary of everything on the board (including all side-by-side drawings), with where each thing actually sits in the picture, including what the user drew themselves. Check it before describing the layout to the user.",
      inputSchema: {}
    },
    guard(async () => text(board.summary(S2.viewedDrawing)))
  );
  reg(
    "clear_board",
    {
      description: "Wipe the assistant's drawing from the board (or only a specific drawing if 'drawing' is given). The user's own drawing stays. Only do this if the user asks.",
      inputSchema: {
        drawing: z.string().optional().describe("Optional drawing id to clear (omit to clear the entire board)")
      }
    },
    guard(async ({ drawing }) => {
      if (drawing) {
        const d = board.ensureDrawing(drawing);
        board.clearDrawing(d.id);
        return drawStep(`Cleared drawing "${d.title}" (${d.id}).`);
      }
      const keepUser = { elements: board.userElements, summary: board.userSummary };
      board.reset();
      board.userElements = keepUser.elements;
      board.userSummary = keepUser.summary;
      S2.viewedDrawing = null;
      return drawStep("Board cleared.");
    })
  );
  async function saveBoard(p, plan, projectDir) {
    await hub.start();
    const res = await hub.request({ type: "export" }, 3e4);
    if (res.noPage || res.timeout || !res.scene) throw new Error("The board tab is not open, so there is nothing to export. Ask the user to open " + hub.url);
    const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const base = path4.resolve(workDir(projectDir), p || path4.join("whiteboard", `board-${stamp}`));
    fs4.mkdirSync(path4.dirname(base), { recursive: true });
    const files = {
      excalidraw: `${base}.excalidraw`,
      transcript: `${base}-transcript.md`,
      state: `${base}-state.json`
    };
    fs4.writeFileSync(files.excalidraw, JSON.stringify(res.scene, null, 2));
    fs4.writeFileSync(files.state, JSON.stringify({ ...board.exportState(), title: S2.title }, null, 2));
    if (res.png) {
      files.png = `${base}.png`;
      fs4.writeFileSync(files.png, Buffer.from(res.png, "base64"));
    }
    const md = transcript.map((t) => `**${t.who === "user" ? "You" : hostName}:** ${t.text}`).join("\n\n");
    fs4.writeFileSync(files.transcript, `# Whiteboard session

${md}
`);
    if (plan) {
      files.plan = `${base}-plan.md`;
      const rel = (f) => path4.relative(path4.dirname(files.plan), f);
      const links = [
        files.png ? `![Board](${rel(files.png)})` : null,
        `Board: [${path4.basename(files.excalidraw)}](${rel(files.excalidraw)}) (open at excalidraw.com) \xB7 Transcript: [${path4.basename(files.transcript)}](${rel(files.transcript)})`
      ].filter((x) => x !== null).join("\n\n");
      fs4.writeFileSync(files.plan, `${plan.trim()}

---

${links}
`);
    }
    if (metrics.events.length > 0) {
      files.metrics = `${base}-metrics.json`;
      fs4.writeFileSync(files.metrics, JSON.stringify(metrics.snapshot(), null, 2));
    }
    return files;
  }
  reg(
    "get_metrics",
    {
      description: "Get timing metrics for the current whiteboard session (per-turn latency breakdown: STT, LLM thinking, TTS, drawing) and the path to the JSONL log file.",
      inputSchema: {}
    },
    guard(async () => text(metrics.formatMarkdown()))
  );
  reg(
    "save_board",
    {
      description: "Save the board as an .excalidraw file and a PNG, plus the chat transcript as Markdown, without ending the session.",
      inputSchema: {
        path: z.string().optional().describe("File path without extension (default: whiteboard/board-<timestamp> in the current project)"),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open_board's project_dir or the server's working directory)")
      }
    },
    guard(async ({ path: p, project_dir }) => {
      const files = await saveBoard(p, void 0, project_dir);
      return text(`Saved:
${Object.values(files).join("\n")}

Board summary:
${board.summary()}`);
    })
  );
  reg(
    "finish_plan",
    {
      description: "End the whiteboard session and hand the plan back to this conversation. Saves the board (.excalidraw, .png), the transcript, and your plan as Markdown, closes the board (or shows a done screen) and brings the user back to this conversation. Call it when the user says they are done or presses Done on the board.",
      inputSchema: {
        plan: z.string().describe(
          "The full plan in Markdown: # title, ## Goal, ## Components (and how they connect), ## Decisions (each with the options considered and why one won), ## Open questions, ## Next steps (concrete build steps in order)."
        ),
        project_dir: z.string().optional().describe("Project directory to save into (defaults to open_board's project_dir or the server's working directory)")
      }
    },
    guard(async ({ plan, project_dir }) => {
      const files = await saveBoard(void 0, plan, project_dir);
      const handoffInstruction = S2.finishInstruction;
      S2.finishInstruction = null;
      clearCloseTimer();
      S2.sessionActive = false;
      S2.closedReason = "finished";
      hub.broadcast({ type: "plan", plan, files });
      setTimeout(focusHost, 1500);
      const handoffGuidance = handoffInstruction ? `The user's handoff instruction is: "${handoffInstruction}"
The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), carry out the user's instruction above using the board and saved files, and link the saved plan/board files where relevant. From here on, work normally in this conversation.` : "The board page now shows a short done screen and the user has been brought back here. In this conversation (not with say), show the user the plan in full, link the plan file, and ask whether to start building it. From here on, work normally in this conversation.";
      return text(
        `Plan handed back. Files:
${Object.values(files).join("\n")}

${handoffGuidance}

Board summary:
${board.summary()}`
      );
    })
  );
  if (!singleTool) {
    for (const [name, def] of defs) {
      tools.push(server.registerTool(name, def.config, def.handler));
    }
  } else {
    const actionNames = [...defs.keys()];
    tools.push(
      server.registerTool(
        "whiteboard",
        {
          description: "Shared Excalidraw whiteboard tool. Pass action and optional params object.\nActions and params:\n- open_board: { title?, fresh?, project_dir?, mode?, url? } (mode: local|cloud)\n- new_drawing: { title, id?, direction?, link_from? }\n- switch_drawing: { id, title?, focus? }\n- focus_view: { ids?, drawing?, zoom? }\n- say: { text }\n- listen: { timeout_seconds? }\n- add_component: { id, label, kind?, near?, importance?, icon?, place?, look?, drawing?, connections?: [{ from?, to?, label?, style?, look? }] } (kinds: service, database, queue, cache, client, storage, external, generic, decision; importance: core|normal|detail; pass connections to draw + wire in one step)\n- draw: { type, id?, text?, title?, items?, icon?, points?, width?, height?, src?, place?, look?, drawing? } (types: text, list, sticky, rectangle, ellipse, diamond, icon, line, arrow, freedraw, image)\n- draw_raw: { elements, id?, relative_to?, drawing? }\n- connect: { from, to, label?, style?, look? } (style: solid|dashed)\n- group: { label, members, id?, look? }\n- annotate: { target, text, side? }\n- update: { id, label?, text?, title?, items?, kind?, importance?, icon? }\n- style: { ids, look?, layer? }\n- move: { id, relative_to, side?, align?, gap? }\n- mark: { target, mark, color? } (circle|strike|cross|underline|check|star|question|clear)\n- remove: { id }\n- highlight: { ids }\n- set_direction: { direction?, root?, reset_positions?, drawing? } (LR|TB|RL|BT)\n- read_board: {}\n- clear_board: { drawing? }\n- save_board: { path?, project_dir? }\n- finish_plan: { plan, project_dir? }\n- get_metrics: {}",
          inputSchema: {
            action: z.enum(actionNames).describe("Whiteboard action to perform"),
            params: z.record(z.string(), z.any()).optional().describe("Parameters for the action (omit or {} if none)")
          }
        },
        guard(async ({ action, params }) => {
          const def = defs.get(action);
          if (!def) return fail(`Unknown action: ${action}`);
          const parsed = z.object(def.config.inputSchema).safeParse(params || {});
          if (!parsed.success) return fail(`Invalid params for ${action}: ${parsed.error.message}`);
          return await def.handler(parsed.data);
        })
      )
    );
  }
  return tools;
}
export {
  Board,
  Hub,
  install
};
/*! Bundled license information:

@dagrejs/dagre/dist/dagre.esm.js:
  (*! For license information please see dagre.esm.js.LEGAL.txt *)
*/
