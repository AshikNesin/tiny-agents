package groot.mobile.feature.chat

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import groot.mobile.data.api.string
import groot.mobile.data.attempt
import groot.mobile.ui.brand.AppIcons
import groot.mobile.ui.components.IconBtn
import groot.mobile.ui.components.LocalContainer
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import org.json.JSONObject

enum class DictationState { Idle, Starting, Recording, Finishing }

fun spliceTranscript(prefix: String, spoken: String): String =
    if (prefix.isNotEmpty() && spoken.isNotEmpty() && !prefix.last().isWhitespace()) "$prefix $spoken" else prefix + spoken

private const val SAMPLE_RATE = 16_000
private const val CHUNK_BYTES = 3_200

private class DictationRun(
    val prefix: String,
    val recording: AtomicBoolean = AtomicBoolean(false),
    var socket: WebSocket? = null,
)

@SuppressLint("MissingPermission")
private fun streamMic(socket: WebSocket, recording: AtomicBoolean) = thread(name = "dictation-mic") {
    val min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val recorder = AudioRecord(
        MediaRecorder.AudioSource.VOICE_RECOGNITION,
        SAMPLE_RATE,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
        maxOf(min, CHUNK_BYTES * 2),
    )
    val buffer = ByteArray(CHUNK_BYTES)
    recorder.startRecording()
    while (recording.get()) {
        val read = recorder.read(buffer, 0, buffer.size)
        if (read > 0) socket.send(buffer.toByteString(0, read))
    }
    recorder.stop()
    recorder.release()
}

@Composable
fun DictationButton(draft: String, onDraftChange: (String) -> Unit, enabled: Boolean, onActiveChange: (Boolean) -> Unit = {}) {
    val container = LocalContainer.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val write by rememberUpdatedState(onDraftChange)
    val active by rememberUpdatedState(onActiveChange)
    var state by remember { mutableStateOf(DictationState.Idle) }
    var run by remember { mutableStateOf<DictationRun?>(null) }

    fun setState(next: DictationState) {
        state = next
        active(next != DictationState.Idle)
    }

    fun end(current: DictationRun) {
        current.recording.set(false)
        current.socket?.close(1000, null)
        if (run !== current) return
        run = null
        setState(DictationState.Idle)
    }

    fun onEvent(current: DictationRun, text: String) {
        if (run !== current) return
        val event = JSONObject(text)
        when (event.string("type")) {
            "ready" -> {
                current.recording.set(true)
                current.socket?.let { streamMic(it, current.recording) }
                setState(DictationState.Recording)
            }
            "text" -> write(spliceTranscript(current.prefix, event.string("committed") + event.string("tentative")))
            "done" -> {
                write(spliceTranscript(current.prefix, event.string("text")))
                end(current)
            }
            "error" -> {
                container.notices.show(event.string("message", "Voice input failed"))
                end(current)
            }
        }
    }

    fun start(scope: CoroutineScope) {
        val current = DictationRun(prefix = draft)
        run = current
        setState(DictationState.Starting)
        scope.launch {
            val path = attempt { container.api.dictationTicket() }.getOrElse { error ->
                container.notices.showError(error, "Could not start voice input")
                end(current)
                return@launch
            }
            if (run !== current) return@launch
            current.socket = container.api.socket(
                path,
                object : WebSocketListener() {
                    override fun onMessage(webSocket: WebSocket, text: String) {
                        scope.launch { onEvent(current, text) }
                    }

                    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                        scope.launch { end(current) }
                    }

                    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                        scope.launch {
                            if (run === current) container.notices.showError(t, "Voice input disconnected")
                            end(current)
                        }
                    }
                },
            )
        }
    }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) start(scope) else container.notices.show("Allow microphone access to use voice input")
    }

    DisposableEffect(Unit) { onDispose { run?.let { it.recording.set(false); it.socket?.close(1000, null) } } }

    var voiceOn by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { voiceOn = attempt { container.api.featureOn("voice") }.getOrDefault(false) }
    if (!voiceOn) return

    val label = when (state) {
        DictationState.Idle -> "Voice input"
        DictationState.Starting -> "Cancel voice input"
        DictationState.Recording -> "Stop voice input"
        DictationState.Finishing -> "Finishing voice input"
    }
    IconBtn(
        icon = if (state == DictationState.Recording) AppIcons.Stop else AppIcons.Mic,
        label = label,
        onClick = {
            val current = run
            when {
                current == null -> {
                    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    if (granted) start(scope) else permission.launch(Manifest.permission.RECORD_AUDIO)
                }
                state == DictationState.Recording -> {
                    current.recording.set(false)
                    current.socket?.send("finish")
                    setState(DictationState.Finishing)
                }
                state == DictationState.Starting -> end(current)
            }
        },
        enabled = enabled && state != DictationState.Finishing,
        tint = if (state == DictationState.Recording) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
    )
}
