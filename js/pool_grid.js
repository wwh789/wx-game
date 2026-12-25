(function (Game) {
  'use strict';

  /**
   * 通用对象池（零 array.splice、O(1) 申请与回收、连续紧凑数组遍历）：
   * - 内部数组 [0, activeCount) 存放存活对象，[activeCount, length) 存放空闲对象
   * - 回收时与末尾存活对象交换下标，避免 splice 移动元素与 GC 抖动
   */
  function ObjectPool(factoryFn, resetFn, initialCapacity) {
    this._factory = factoryFn;
    this._reset = resetFn || null;
    this.items = [];
    this.activeCount = 0;

    var count = initialCapacity > 0 ? initialCapacity : 0;
    for (var i = 0; i < count; i++) {
      var obj = this._factory();
      obj.active = false;
      obj._poolIndex = i;
      this.items.push(obj);
    }
  }

  ObjectPool.prototype.acquire = function () {
    var obj;
    if (this.activeCount < this.items.length) {
      obj = this.items[this.activeCount];
    } else {
      obj = this._factory();
      obj._poolIndex = this.items.length;
      this.items.push(obj);
    }

    obj.active = true;
    this.activeCount += 1;

    if (this._reset) {
      this._reset(obj);
    }
    return obj;
  };

  ObjectPool.prototype.release = function (obj) {
    if (!obj || !obj.active) {
      return false;
    }

    var idx = obj._poolIndex;
    var lastIdx = this.activeCount - 1;
    if (idx < 0 || idx > lastIdx) {
      return false;
    }

    if (idx !== lastIdx) {
      var lastObj = this.items[lastIdx];
      this.items[idx] = lastObj;
      lastObj._poolIndex = idx;
      this.items[lastIdx] = obj;
      obj._poolIndex = lastIdx;
    }

    obj.active = false;
    this.activeCount = lastIdx;
    return true;
  };

  ObjectPool.prototype.releaseAll = function () {
    for (var i = 0; i < this.activeCount; i++) {
      this.items[i].active = false;
    }
    this.activeCount = 0;
  };

  /**
   * 倒序遍历所有存活对象，允许在回调中安全调用 release(obj) 而不漏遍历
   */
  ObjectPool.prototype.forEachActive = function (callback, thisArg) {
    for (var i = this.activeCount - 1; i >= 0; i--) {
      callback.call(thisArg, this.items[i], i);
    }
  };

  ObjectPool.prototype.getActiveCount = function () {
    return this.activeCount;
  };

  ObjectPool.prototype.getCapacity = function () {
    return this.items.length;
  };

  /**
   * 空间哈希网格（每帧 O(1) clear、无字符串键拼接、零 GC 复用桶与结果数组）：
   * - 采用定长 2 的幂哈希表 + 帧代次戳（stamp），clear 仅递增整型时间戳
   * - insert 按实体包围盒写入重叠格子，确保大体型坦克/Boss 也不会漏检
   * - queryRadius 利用实体 _gridQueryStamp 去重，返回复用数组
   */
  function SpatialHashGrid(cellSize, tableSize, queryBufferCapacity) {
    var gridCfg = Game.CONFIG.GRID;
    this.cellSize = cellSize || gridCfg.CELL_SIZE;
    this._invCellSize = 1 / this.cellSize;

    var rawTableSize = tableSize || gridCfg.TABLE_SIZE;
    // 确保哈希表长度为 2 的幂，便于按位与快速取模
    var pow2 = 1;
    while (pow2 < rawTableSize) {
      pow2 <<= 1;
    }
    this._tableSize = pow2;
    this._mask = pow2 - 1;
    this._primeX = gridCfg.HASH_PRIME_X;
    this._primeY = gridCfg.HASH_PRIME_Y;

    this._buckets = new Array(pow2);
    for (var i = 0; i < pow2; i++) {
      this._buckets[i] = [];
    }
    this._bucketCounts = new Int32Array(pow2);
    this._bucketStamps = new Int32Array(pow2);
    this._stamp = 1;
    this._queryStamp = 1;

    var bufCap = queryBufferCapacity || gridCfg.QUERY_BUFFER_CAPACITY;
    this._queryBuffer = new Array(bufCap);
    this._queryBuffer.length = 0;
  }

  SpatialHashGrid.prototype.clear = function () {
    this._stamp += 1;
    if (this._stamp >= 0x3fffffff) {
      this._bucketStamps.fill(0);
      this._stamp = 1;
    }
  };

  SpatialHashGrid.prototype.insert = function (item) {
    var inv = this._invCellSize;
    var r = item.radius > 0 ? item.radius : 0;
    var minCx = Math.floor((item.x - r) * inv);
    var maxCx = Math.floor((item.x + r) * inv);
    var minCy = Math.floor((item.y - r) * inv);
    var maxCy = Math.floor((item.y + r) * inv);

    var mask = this._mask;
    var primeX = this._primeX;
    var primeY = this._primeY;
    var stamp = this._stamp;
    var buckets = this._buckets;
    var counts = this._bucketCounts;
    var stamps = this._bucketStamps;

    for (var cy = minCy; cy <= maxCy; cy++) {
      var hashY = Math.imul(cy, primeY);
      for (var cx = minCx; cx <= maxCx; cx++) {
        var h = (Math.imul(cx, primeX) ^ hashY) & mask;
        if (stamps[h] !== stamp) {
          stamps[h] = stamp;
          counts[h] = 0;
        }
        var c = counts[h];
        buckets[h][c] = item;
        counts[h] = c + 1;
      }
    }
  };

  /**
   * 半径查询：返回与圆 (x, y, radius) 接触或重叠的全部实体（考虑实体的 radius）
   * @param {number} x
   * @param {number} y
   * @param {number} radius
   * @param {Array} [outBuffer] 可选外部复用数组，缺省时复用网格内置缓冲区
   * @returns {Array}
   */
  SpatialHashGrid.prototype.queryRadius = function (x, y, radius, outBuffer) {
    var out = outBuffer || this._queryBuffer;
    out.length = 0;

    this._queryStamp += 1;
    if (this._queryStamp >= 0x3fffffff) {
      this._queryStamp = 1;
    }
    var qStamp = this._queryStamp;

    var inv = this._invCellSize;
    var minCx = Math.floor((x - radius) * inv);
    var maxCx = Math.floor((x + radius) * inv);
    var minCy = Math.floor((y - radius) * inv);
    var maxCy = Math.floor((y + radius) * inv);

    var mask = this._mask;
    var primeX = this._primeX;
    var primeY = this._primeY;
    var stamp = this._stamp;
    var buckets = this._buckets;
    var counts = this._bucketCounts;
    var stamps = this._bucketStamps;

    for (var cy = minCy; cy <= maxCy; cy++) {
      var hashY = Math.imul(cy, primeY);
      for (var cx = minCx; cx <= maxCx; cx++) {
        var h = (Math.imul(cx, primeX) ^ hashY) & mask;
        if (stamps[h] !== stamp) {
          continue;
        }
        var bucket = buckets[h];
        var len = counts[h];
        for (var i = 0; i < len; i++) {
          var item = bucket[i];
          if (item._gridQueryStamp === qStamp) {
            continue;
          }
          item._gridQueryStamp = qStamp;

          var dx = item.x - x;
          var dy = item.y - y;
          var reach = radius + (item.radius > 0 ? item.radius : 0);
          if (dx * dx + dy * dy <= reach * reach) {
            out.push(item);
          }
        }
      }
    }

    return out;
  };

  Game.ObjectPool = ObjectPool;
  Game.SpatialHashGrid = SpatialHashGrid;
})(window.Game = window.Game || {});
