package groot.mobile.data

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import groot.mobile.data.api.TinyAgentsApi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Response

class ImageStore(private val api: TinyAgentsApi) {
    private val cache = object : LruCache<String, Bitmap>(CACHE_BYTES) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    fun cached(key: String): Bitmap? = cache.get(key)

    fun clear() = cache.evictAll()

    suspend fun load(uploadId: String, maxSidePx: Int = MAX_SIDE_PX): Bitmap? =
        loadFrom(uploadId, maxSidePx) { api.uploadContent(uploadId) }

    suspend fun toolImage(botId: String, callId: String, chatId: String?): Bitmap? =
        loadFrom(toolImageKey(botId, callId, chatId), THUMB_SIDE_PX) { api.toolImage(botId, callId, chatId) }

    suspend fun artifact(botId: String, artifactId: String, seq: Int): Bitmap? =
        loadFrom("artifact:$botId:$artifactId:$seq", MAX_SIDE_PX) { api.artifactRaw(botId, artifactId, seq) }

    private suspend fun loadFrom(key: String, maxSidePx: Int, fetch: suspend () -> Response): Bitmap? {
        cache.get(key)?.let { return it }
        return try {
            val bytes = fetch().use { response -> withContext(Dispatchers.IO) { response.body.bytes() } }
            withContext(Dispatchers.Default) { decode(bytes, maxSidePx) }?.also { cache.put(key, it) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
    }

    private fun decode(bytes: ByteArray, maxSidePx: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSidePx) sample *= 2
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    }

    companion object {
        private const val CACHE_BYTES = 48 * 1024 * 1024
        private const val MAX_SIDE_PX = 1600
        private const val THUMB_SIDE_PX = 320

        fun toolImageKey(botId: String, callId: String, chatId: String?) = "tool:$botId:${chatId.orEmpty()}:$callId"
    }
}
