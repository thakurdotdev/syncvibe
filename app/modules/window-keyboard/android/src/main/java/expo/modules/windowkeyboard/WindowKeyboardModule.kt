package expo.modules.windowkeyboard

import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class WindowKeyboardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WindowKeyboard")

    // Read the window directly. The JS keyboard event cache can outlive the input's window.
    AsyncFunction("isVisible") Coroutine { ->
      withContext(Dispatchers.Main.immediate) {
        val view = appContext.currentActivity?.window?.decorView ?: return@withContext null
        ViewCompat.getRootWindowInsets(view)?.isVisible(WindowInsetsCompat.Type.ime())
      }
    }
  }
}
