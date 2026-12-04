package expo.modules.mvmsteps

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Donanım sayacının bir okuması: açılıştan beri adım, açılış anı ve okuma anı (epoch ms). */
data class StepReading(val steps: Double, val bootTime: Double, val time: Double)

object StepSensor {
  /**
   * Sayacı ayrı bir iş parçacığında okur ve en fazla timeoutMs bekler (ana iş parçacığında çağırma).
   * Sensör yoksa ya da değer gelmezse (bazı telefonlar yalnızca yeni adımda gönderir) null.
   */
  fun readBlocking(ctx: Context, timeoutMs: Long): StepReading? {
    val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as? SensorManager ?: return null
    val sensor = sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER) ?: return null
    val thread = HandlerThread("mvm-steps").apply { start() }
    val latch = CountDownLatch(1)
    var value: Float? = null
    val listener = object : SensorEventListener {
      override fun onSensorChanged(event: SensorEvent) {
        if (value == null) value = event.values[0]
        latch.countDown()
      }
      override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}
    }
    try {
      sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL, Handler(thread.looper))
      latch.await(timeoutMs, TimeUnit.MILLISECONDS)
    } finally {
      sm.unregisterListener(listener)
      thread.quitSafely()
    }
    val v = value ?: return null
    val now = System.currentTimeMillis()
    return StepReading(v.toDouble(), (now - SystemClock.elapsedRealtime()).toDouble(), now.toDouble())
  }
}

/**
 * Arka planda alınan okumaların günlüğü (SharedPreferences). Uygulama açılınca JS okur, adımları
 * okuma zamanlarına göre günlere dağıtır ve işlediklerini siler. En fazla MAX kayıt tutulur.
 */
object StepLog {
  private const val PREFS = "mvm_steps"
  private const val KEY = "log"
  private const val MAX = 600 // 15 dk'da bir ≈ 6 gün

  @Synchronized
  fun append(ctx: Context, r: StepReading) {
    val arr = load(ctx)
    arr.put(JSONArray().put(r.time).put(r.steps).put(r.bootTime))
    val trimmed = if (arr.length() > MAX) JSONArray().also { out -> for (i in arr.length() - MAX until arr.length()) out.put(arr.get(i)) } else arr
    save(ctx, trimmed)
  }

  @Synchronized
  fun read(ctx: Context): List<StepReading> {
    val arr = load(ctx)
    return (0 until arr.length()).mapNotNull { i ->
      val e = arr.optJSONArray(i) ?: return@mapNotNull null
      StepReading(e.optDouble(1), e.optDouble(2), e.optDouble(0))
    }
  }

  /** upTo (dahil) zamanına kadarki kayıtları siler. */
  @Synchronized
  fun clear(ctx: Context, upTo: Double) {
    val arr = load(ctx)
    val out = JSONArray()
    for (i in 0 until arr.length()) {
      val e = arr.optJSONArray(i) ?: continue
      if (e.optDouble(0) > upTo) out.put(e)
    }
    save(ctx, out)
  }

  private fun load(ctx: Context) = try {
    JSONArray(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]"))
  } catch (e: Exception) {
    JSONArray()
  }

  private fun save(ctx: Context, arr: JSONArray) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, arr.toString()).apply()
  }
}

/** 15 dakikada bir (Android'in izin verdiği en sık aralık) sayacı okuyup günlüğe yazar. */
class StepLogWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
  override fun doWork(): Result {
    StepSensor.readBlocking(applicationContext, 8000)?.let { StepLog.append(applicationContext, it) }
    return Result.success()
  }

  companion object {
    private const val NAME = "mvm-step-log"

    fun schedule(ctx: Context) {
      val req = PeriodicWorkRequestBuilder<StepLogWorker>(15, TimeUnit.MINUTES).build()
      WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(NAME, ExistingPeriodicWorkPolicy.KEEP, req)
    }
  }
}
