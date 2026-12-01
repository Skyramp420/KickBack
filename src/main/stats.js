// Lightweight system stats for the overlay. Only polled while the overlay is visible.
const os = require('os');
const { execFile } = require('child_process');

let lastCpu = snapshotCpu();

function snapshotCpu() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  return { idle, total };
}

function cpuPercent() {
  const now = snapshotCpu();
  const dIdle = now.idle - lastCpu.idle;
  const dTotal = now.total - lastCpu.total;
  lastCpu = now;
  return dTotal > 0 ? Math.round(100 * (1 - dIdle / dTotal)) : 0;
}

function gpu() {
  return new Promise((resolve) => {
    execFile('nvidia-smi',
      ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 2500 },
      (err, out) => {
        if (err || !out) return resolve(null);
        const [name, util, temp, used, total] = out.trim().split('\n')[0].split(',').map((s) => s.trim());
        resolve({ name, util: +util, temp: +temp, vramUsed: +used, vramTotal: +total });
      });
  });
}

async function read() {
  const total = os.totalmem(), free = os.freemem();
  return {
    cpu: cpuPercent(),
    ramUsed: (total - free) / 1024 ** 3,
    ramTotal: total / 1024 ** 3,
    gpu: await gpu()
  };
}

module.exports = { read };
