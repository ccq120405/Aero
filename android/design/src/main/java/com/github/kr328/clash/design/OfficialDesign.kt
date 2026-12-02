package com.github.kr328.clash.design

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.view.View
import android.view.inputmethod.EditorInfo
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import com.github.kr328.clash.design.databinding.DesignOfficialBinding
import com.github.kr328.clash.design.util.applyFrom
import com.github.kr328.clash.design.util.layoutInflater
import com.github.kr328.clash.design.util.root

class OfficialDesign(
    context: Context,
    private val onSave: (String) -> Unit,
) : Design<Unit>(context) {
    private val binding = DesignOfficialBinding
        .inflate(context.layoutInflater, context.root, false)
    private var locked = false

    override val root: View
        get() = binding.root

    init {
        binding.self = this
        binding.surface = surface
        binding.activityBarLayout.applyFrom(context)
        setupWebView(binding.webView)
        binding.saveButton.setOnClickListener { saveCurrent() }
        binding.addressInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO) {
                saveCurrent()
                true
            } else {
                false
            }
        }
    }

    fun setLocked(value: Boolean) {
        locked = value
        val editor = if (value) View.GONE else View.VISIBLE
        binding.addressInput.isEnabled = !value
        binding.saveButton.visibility = editor
        (binding.addressInput.parent as? View)?.let { parent ->
            // Keep the address visible when locked so users can see the fixed site.
            parent.visibility = View.VISIBLE
        }
        binding.saveButton.isEnabled = !value
    }

    fun setAddress(value: String) {
        if (binding.addressInput.text?.toString() != value) {
            binding.addressInput.setText(value)
        }
        if (value.isBlank()) {
            binding.emptyHint.visibility = View.VISIBLE
            binding.webView.visibility = View.GONE
            binding.webView.loadUrl("about:blank")
            return
        }
        binding.emptyHint.visibility = View.GONE
        binding.webView.visibility = View.VISIBLE
        if (binding.webView.url != value) {
            binding.webView.loadUrl(value)
        }
    }

    private fun saveCurrent() {
        if (locked) return
        onSave(binding.addressInput.text?.toString().orEmpty())
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView(webView: WebView) {
        webView.setBackgroundColor(Color.WHITE)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.cacheMode = WebSettings.LOAD_DEFAULT
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                return false
            }
        }
    }
}
