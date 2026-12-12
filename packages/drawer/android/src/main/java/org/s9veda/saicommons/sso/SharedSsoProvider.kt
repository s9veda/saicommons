package org.s9veda.saicommons.sso

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

/** Read-only ContentProvider exposing encrypted SSO state to signature-verified s9veda sibling apps. */
class SharedSsoProvider : ContentProvider() {
  override fun onCreate(): Boolean = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
    val ctx = context ?: throw SecurityException("Missing provider context")
    SharedSsoTrust.verifyCaller(ctx, callingPackage)
    return when (method) {
      METHOD_GET -> SharedSsoStore.readBundle(ctx)
      else -> throw IllegalArgumentException("Unsupported SSO provider method: $method")
    }
  }

  override fun query(
    uri: Uri,
    projection: Array<out String>?,
    selection: String?,
    selectionArgs: Array<out String>?,
    sortOrder: String?,
  ): Cursor? = null

  override fun getType(uri: Uri): String? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? =
    throw UnsupportedOperationException("SharedSsoProvider is read-only")

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int =
    throw UnsupportedOperationException("SharedSsoProvider is read-only")

  override fun update(
    uri: Uri,
    values: ContentValues?,
    selection: String?,
    selectionArgs: Array<out String>?,
  ): Int = throw UnsupportedOperationException("SharedSsoProvider is read-only")

  companion object {
    const val METHOD_GET = "get"
  }
}
