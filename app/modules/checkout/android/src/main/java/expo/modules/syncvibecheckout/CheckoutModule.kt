package expo.modules.syncvibecheckout

import android.content.Intent
import com.razorpay.Checkout
import com.razorpay.CheckoutActivity
import com.razorpay.ExternalWalletListener
import com.razorpay.PaymentResultWithDataListener
import com.razorpay.PaymentData
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CheckoutModule : Module(), PaymentResultWithDataListener, ExternalWalletListener {
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("SyncVibeCheckout")

    AsyncFunction("open") { options: String, promise: Promise ->
      check(pending == null)
      val activity = checkNotNull(appContext.currentActivity)
      val intent = Intent(activity, CheckoutActivity::class.java).apply {
        putExtra("OPTIONS", options)
        putExtra("FRAMEWORK", "react_native")
      }
      activity.startActivityForResult(intent, Checkout.RZP_REQUEST_CODE)
      pending = promise
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { activity, (request, result, data) ->
      if (request == Checkout.RZP_REQUEST_CODE && pending != null) {
        try {
          Checkout.handleActivityResult(activity, request, result, data, this@CheckoutModule, this@CheckoutModule)
        } catch (_: Exception) {
          finish("unknown")
        }
      }
    }

    OnDestroy { finish("unknown") }
  }

  private fun finish(status: String) {
    val promise = pending
    pending = null
    promise?.resolve(status)
  }

  // Only the server's verified webhook grants access.
  override fun onPaymentSuccess(id: String?, data: PaymentData?) = finish("submitted")
  override fun onPaymentError(code: Int, message: String?, data: PaymentData?) =
    finish(if (code == Checkout.PAYMENT_CANCELED) "cancelled" else "failed")
  override fun onExternalWalletSelected(wallet: String?, data: PaymentData?) = finish("unknown")
}
