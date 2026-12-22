package groot.mobile.data

import groot.mobile.data.api.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class OwnerChoice { Approve, Deny, AlwaysAllow, EveryBot, ThisChat, Answer, Dismiss, SignIn, NotNow }

class OwnerDecisions(private val scope: CoroutineScope, private val notices: Notices) {
    private val _settling = MutableStateFlow<Map<Int, OwnerChoice>>(emptyMap())
    val settling: StateFlow<Map<Int, OwnerChoice>> = _settling.asStateFlow()

    fun settle(taskId: Int, choice: OwnerChoice, failure: String, settled: () -> Unit = {}, block: suspend () -> Unit): Job? {
        val before = _settling.getAndUpdate { if (taskId in it) it else it + (taskId to choice) }
        if (taskId in before) return null
        return scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                release(taskId)
                throw e
            } catch (e: Exception) {
                release(taskId)
                if (e is ApiException && e.status == CONFLICT && choice !in SIGN_IN_CHOICES) notices.show(NO_LONGER_WAITING) else notices.showError(e, failure)
            }
            settled()
        }
    }

    fun clear() {
        _settling.value = emptyMap()
    }

    private fun release(taskId: Int) = _settling.update { it - taskId }

    companion object {
        const val NO_LONGER_WAITING = "That request is no longer waiting for you."
        private const val CONFLICT = 409
        private val SIGN_IN_CHOICES = setOf(OwnerChoice.SignIn, OwnerChoice.NotNow)
    }
}
