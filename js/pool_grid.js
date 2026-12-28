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

  /**
   * 地面持久区域池（统一回收复用冰霜地、熔岩焦坑火海、感电雷坑电网）：
   * - 硬上限 10 个（CONFIG.POOL.GROUND_ZONE_MAX_CAPACITY），冰/火/雷每种最多 4 个（GROUND_ZONE_MAX_PER_KIND）
   * - 同位合并：65px 半径内若已存在同类型区域，直接刷新时长并略微扩大旧区域，禁止原地叠画多层贴图
   * - 内置预分配冰锥簇槽位（零 GC），保证 300 怪同屏稳跑 60 FPS
   */
  var MAX_ZONE_ICE_SPIKES = 14;

  function createGroundZone() {
    var spikes = new Array(MAX_ZONE_ICE_SPIKES);
    for (var i = 0; i < MAX_ZONE_ICE_SPIKES; i++) {
      spikes[i] = {
        dx: 0,
        dy: 0,
        variant: 0, // 0 = vfx_ice_cluster_1, 1 = vfx_ice_cluster_2
        scale: 1,
        delay: 0,
        flipX: 1,
        rot: 0
      };
    }
    return {
      active: false,
      _poolIndex: -1,
      _merged: false,
      kind: 'frost', // 'frost' | 'fire' | 'electric'
      x: 0,
      y: 0,
      baseRadius: 80,
      radius: 80,
      timer: 0,
      duration: 3.0,
      fadeOutDuration: 0.45,
      level: 3,
      isMax: false,
      dotDamage: 0,
      dotInterval: 0.5,
      statusDuration: 3.0,
      slowFactor: 0.5,
      rot: 0,
      seed: 0,
      spawnOrder: 0,
      iceSpikes: spikes,
      iceSpikeCount: 0
    };
  }

  function resetGroundZone(z) {
    z._merged = false;
    z.kind = 'frost';
    z.x = 0;
    z.y = 0;
    z.baseRadius = 80;
    z.radius = 80;
    z.timer = 0;
    z.duration = 3.0;
    z.fadeOutDuration = 0.45;
    z.level = 3;
    z.isMax = false;
    z.dotDamage = 0;
    z.dotInterval = 0.5;
    z.statusDuration = 3.0;
    z.slowFactor = 0.5;
    z.rot = 0;
    z.seed = 0;
    z.iceSpikeCount = 0;
  }

  function GroundZonePool(maxCapacity) {
    var poolCfg = Game.CONFIG && Game.CONFIG.POOL ? Game.CONFIG.POOL : {};
    this.baseMaxCapacity = maxCapacity || poolCfg.GROUND_ZONE_MAX_CAPACITY || 10;
    this.maxCapacity = this.baseMaxCapacity;
    this.maxPerKind = poolCfg.GROUND_ZONE_MAX_PER_KIND || 4;
    this.baseMergeRadius = poolCfg.GROUND_ZONE_MERGE_RADIUS || 65;
    this.mergeRadius = this.baseMergeRadius;
    this.noOverlapRadius = 0; // 高密度战斗启用时防跨类型原地叠绘
    this.mergeGrowRatio = poolCfg.GROUND_ZONE_MERGE_GROW_RATIO || 1.07;
    this.maxRadiusMult = poolCfg.GROUND_ZONE_MAX_RADIUS_MULT || 1.30;
    this._pool = new ObjectPool(createGroundZone, resetGroundZone, this.baseMaxCapacity);
    this._nextOrder = 1;
    this.items = this._pool.items;
    this.activeCount = 0;
  }

  GroundZonePool.prototype.setDynamicLimits = function (maxCap, noOverlapRadius) {
    var targetCap = maxCap > 0 && maxCap < this.baseMaxCapacity ? maxCap : this.baseMaxCapacity;
    this.maxCapacity = targetCap;
    this.noOverlapRadius = noOverlapRadius > 0 ? noOverlapRadius : 0;
    this.mergeRadius = this.noOverlapRadius > this.baseMergeRadius ? this.noOverlapRadius : this.baseMergeRadius;

    // 若当前活跃地面区超出动态上限，立即按最早生成顺序回收多余区域
    while (this._pool.activeCount > this.maxCapacity) {
      var items = this._pool.items;
      var oldest = items[0];
      for (var i = 1; i < this._pool.activeCount; i++) {
        if (items[i].spawnOrder < oldest.spawnOrder) {
          oldest = items[i];
        }
      }
      if (!oldest) {
        break;
      }
      this._pool.release(oldest);
    }
    this.activeCount = this._pool.activeCount;
  };

  GroundZonePool.prototype.acquire = function (kind, x, y, radius, duration) {
    var k = kind || 'frost';
    var items = this._pool.items;
    var count = this._pool.activeCount;
    var mergeRSq = this.mergeRadius * this.mergeRadius;

    // 1. 同位合并：若 65px（高密度 78px）半径内已存在同类型区域，直接刷新并略微扩大旧区域，禁止原地叠画多层贴图
    var nearestSame = null;
    var nearestDistSq = mergeRSq;
    for (var m = 0; m < count; m++) {
      var cur = items[m];
      if (!cur.active || cur.kind !== k) {
        continue;
      }
      var dx = cur.x - x;
      var dy = cur.y - y;
      var dSq = dx * dx + dy * dy;
      if (dSq <= nearestDistSq) {
        nearestDistSq = dSq;
        nearestSame = cur;
      }
    }

    if (nearestSame) {
      var maxAllowedR = Math.max(nearestSame.baseRadius, radius) * this.maxRadiusMult;
      var grownR = Math.max(nearestSame.radius, radius) * this.mergeGrowRatio;
      nearestSame.radius = grownR > maxAllowedR ? maxAllowedR : grownR;
      nearestSame.duration = duration > nearestSame.duration ? duration : nearestSame.duration;
      nearestSame.timer = 0;
      nearestSame.spawnOrder = this._nextOrder++;
      nearestSame._merged = true;
      this.activeCount = this._pool.activeCount;
      return nearestSame;
    }

    // 1b. 高密度战斗禁跨类型原地叠绘：若新落点紧贴已有其他类型地面 DoT 区，先回收被重叠的旧区域再写入新区域
    if (this.noOverlapRadius > 0) {
      var noOvSq = this.noOverlapRadius * this.noOverlapRadius;
      for (var ov = count - 1; ov >= 0; ov--) {
        var existing = items[ov];
        if (!existing.active || existing.kind === k) {
          continue;
        }
        var odx = existing.x - x;
        var ody = existing.y - y;
        if (odx * odx + ody * ody <= noOvSq) {
          this._pool.release(existing);
        }
      }
      count = this._pool.activeCount;
    }

    // 2. 单类型上限（冰/火/雷每种最多同时存在 4 个）：超出回收该类型最旧区域
    var kindCount = 0;
    var oldestSameKind = null;
    for (var c = 0; c < count; c++) {
      var itemK = items[c];
      if (itemK.active && itemK.kind === k) {
        kindCount += 1;
        if (!oldestSameKind || itemK.spawnOrder < oldestSameKind.spawnOrder) {
          oldestSameKind = itemK;
        }
      }
    }
    if (kindCount >= this.maxPerKind && oldestSameKind) {
      this._pool.release(oldestSameKind);
      count = this._pool.activeCount;
    }

    // 3. 全局硬上限（常态 10 / 高密度战斗 8）：超出回收全局最旧区域
    while (count >= this.maxCapacity) {
      var oldest = items[0];
      for (var i = 1; i < count; i++) {
        if (items[i].spawnOrder < oldest.spawnOrder) {
          oldest = items[i];
        }
      }
      if (!oldest) {
        break;
      }
      this._pool.release(oldest);
      count = this._pool.activeCount;
    }

    var z = this._pool.acquire();
    z._merged = false;
    z.kind = k;
    z.x = x;
    z.y = y;
    z.baseRadius = radius;
    z.radius = radius;
    z.duration = duration;
    z.timer = 0;
    z.spawnOrder = this._nextOrder++;
    this.activeCount = this._pool.activeCount;
    return z;
  };

  GroundZonePool.prototype.release = function (z) {
    var ok = this._pool.release(z);
    this.activeCount = this._pool.activeCount;
    return ok;
  };

  GroundZonePool.prototype.releaseAll = function () {
    this._pool.releaseAll();
    this.activeCount = 0;
    this._nextOrder = 1;
  };

  GroundZonePool.prototype.getActiveCount = function () {
    return this._pool.activeCount;
  };

  GroundZonePool.prototype.getCapacity = function () {
    return this.maxCapacity;
  };

  Game.ObjectPool = ObjectPool;
  Game.SpatialHashGrid = SpatialHashGrid;
  Game.GroundZonePool = GroundZonePool;
})(window.Game = window.Game || {});
