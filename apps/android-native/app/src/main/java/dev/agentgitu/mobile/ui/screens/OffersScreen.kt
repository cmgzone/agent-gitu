package dev.agentgitu.mobile.ui.screens

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.agentgitu.mobile.data.network.PikpamOffer
import dev.agentgitu.mobile.data.network.PikpamOfferClaim
import dev.agentgitu.mobile.ui.components.*
import dev.agentgitu.mobile.ui.theme.LocalStitchPalette
import dev.agentgitu.mobile.ui.viewmodel.AppUiState
import dev.agentgitu.mobile.ui.viewmodel.GituAppViewModel
import java.util.Locale

private val OFFER_MONTHS = listOf(
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
)

internal fun formatOfferCredits(value: Double): String {
    if (value <= 0.0) return "0"
    val rounded = Math.round(value * 100.0) / 100.0
    return if (rounded == Math.floor(rounded)) {
        String.format(Locale.US, "%,d", rounded.toLong())
    } else {
        String.format(Locale.US, "%.2f", rounded).trimEnd('0').trimEnd('.')
    }
}

internal fun formatOfferDate(iso: String?): String? {
    val raw = iso?.trim().orEmpty()
    if (raw.length < 10) return null
    val date = raw.substring(0, 10)
    val parts = date.split('-')
    if (parts.size != 3) return null
    val year = parts[0]
    val month = parts[1].toIntOrNull() ?: return null
    val day = parts[2].toIntOrNull() ?: return null
    if (month !in 1..12 || day !in 1..31) return null
    return "${OFFER_MONTHS[month - 1]} $day, $year"
}

/**
 * Client-facing list of admin-posted Pikpam offer / claim cards.
 * Signed-out visitors can preview active offers; claiming requires Pikpam sign-in.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OffersScreen(
    state: AppUiState,
    vm: GituAppViewModel,
    onBack: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val signedIn = state.pikpamSignedIn || state.pikpamEmail.isNotBlank()
    var showSignIn by remember { mutableStateOf(false) }

    LaunchedEffect(state.pikpamSignedIn) {
        if (state.pikpamSignedIn) showSignIn = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            StitchCircleIconButton(
                icon = Icons.AutoMirrored.Filled.ArrowBack,
                contentDescription = "Back",
                onClick = onBack,
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Offers & Rewards",
                    style = MaterialTheme.typography.titleLarge,
                    color = s.onSurface,
                )
                Text(
                    text = if (signedIn) {
                        buildString {
                            append(state.pikpamEmail.ifBlank { "Pikpam account" })
                            if (state.pikpamCreditsLabel.isNotBlank()) {
                                append(" · ")
                                append(state.pikpamCreditsLabel)
                            }
                        }
                    } else {
                        "Claim bonus credits, promo codes & rewards"
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            StitchCircleIconButton(
                icon = Icons.Default.Refresh,
                contentDescription = "Refresh offers",
                onClick = { vm.refreshOffers() },
            )
        }

        HorizontalDivider(color = s.outlineVariant)

        PullToRefreshBox(
            isRefreshing = state.offersLoading,
            onRefresh = { vm.refreshOffers() },
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (!signedIn) {
                    item(key = "offers_signin") {
                        StitchCard(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Icon(
                                        Icons.Default.CardGiftcard,
                                        contentDescription = null,
                                        tint = s.primary,
                                        modifier = Modifier.size(20.dp),
                                    )
                                    Text(
                                        text = "Sign in to claim",
                                        style = MaterialTheme.typography.titleSmall,
                                        color = s.onSurface,
                                    )
                                }
                                Text(
                                    text = "Sign in with your Pikpam account to claim offers and receive bonus credits or reward codes.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = s.onSurfaceVariant,
                                )
                                StitchPrimaryButton(
                                    text = "Sign in with Pikpam",
                                    onClick = { showSignIn = true },
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                }

                if (!state.connected && !state.errorMessage.isNullOrBlank()) {
                    item(key = "offers_local_error") {
                        StitchBanner(text = state.errorMessage.orEmpty(), isError = true)
                    }
                }
                if (!state.connected && !state.bannerMessage.isNullOrBlank()) {
                    item(key = "offers_local_banner") {
                        StitchBanner(text = state.bannerMessage.orEmpty(), isError = false)
                    }
                }
                if (!state.offersError.isNullOrBlank() && state.offers.isNotEmpty()) {
                    item(key = "offers_refresh_error") {
                        StitchBanner(text = state.offersError.orEmpty(), isError = true)
                    }
                }

                if (state.offers.isEmpty()) {
                    item(key = "offers_empty_state") {
                        OffersEmptyState(
                            loading = state.offersLoading,
                            loaded = state.offersLoaded,
                            error = state.offersError,
                            onRetry = { vm.refreshOffers() },
                        )
                    }
                }

                items(state.offers, key = { it.id }) { offer ->
                    OfferCard(
                        offer = offer,
                        signedIn = signedIn,
                        claiming = offer.id in state.claimingOfferIds,
                        onClaim = { vm.claimOffer(offer.id) },
                        onSignIn = { showSignIn = true },
                    )
                }
            }
        }
    }

    if (showSignIn) {
        OfferSignInDialog(
            state = state,
            initialEmail = state.pikpamEmail,
            onDismiss = { showSignIn = false },
            onSignIn = { email, password -> vm.signInWithPikpam(email, password) },
        )
    }
}

@Composable
private fun OffersEmptyState(
    loading: Boolean,
    loaded: Boolean,
    error: String?,
    onRetry: () -> Unit,
) {
    val s = LocalStitchPalette.current
    StitchCard(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            when {
                loading && !loaded -> {
                    CircularProgressIndicator(
                        modifier = Modifier.size(24.dp),
                        strokeWidth = 2.5.dp,
                        color = s.primary,
                    )
                    Text(
                        text = "Loading offers…",
                        style = MaterialTheme.typography.titleSmall,
                        color = s.onSurface,
                    )
                    Text(
                        text = "Fetching the latest claim cards from Pikpam.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                }
                !error.isNullOrBlank() -> {
                    Text(
                        text = "Couldn't load offers",
                        style = MaterialTheme.typography.titleSmall,
                        color = s.onSurface,
                    )
                    Text(
                        text = error,
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    StitchSecondaryButton(
                        text = "Retry",
                        onClick = onRetry,
                        outlined = true,
                    )
                }
                loaded -> {
                    Text(
                        text = "No offers available right now",
                        style = MaterialTheme.typography.titleSmall,
                        color = s.onSurface,
                    )
                    Text(
                        text = "New claim cards from the Pikpam team will appear here as soon as they go live.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                    StitchSecondaryButton(
                        text = "Refresh",
                        onClick = onRetry,
                        outlined = true,
                    )
                }
                else -> {
                    Text(
                        text = "Offers & Claim Cards",
                        style = MaterialTheme.typography.titleSmall,
                        color = s.onSurface,
                    )
                    Text(
                        text = "Pull to refresh to load active claim cards from Pikpam.",
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
private fun OfferCard(
    offer: PikpamOffer,
    signedIn: Boolean,
    claiming: Boolean,
    onClaim: () -> Unit,
    onSignIn: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current

    fun copy(text: String) {
        clipboard.setText(AnnotatedString(text))
        Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
    }

    StitchCard(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            val badge = offer.badge?.trim()?.takeIf { it.isNotBlank() }
            val hasReward = offer.rewardCredits > 0.0
            if (badge != null || hasReward) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (badge != null) {
                        StitchBadge(text = badge, tone = BadgeTone.WARNING)
                    }
                    if (hasReward) {
                        StitchBadge(
                            text = "+${formatOfferCredits(offer.rewardCredits)} credits",
                            tone = BadgeTone.SUCCESS,
                        )
                    }
                }
            }

            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    text = offer.title.trim().ifBlank { "Offer" },
                    style = MaterialTheme.typography.titleLarge,
                    color = s.onSurface,
                )
                offer.subtitle?.trim()?.takeIf { it.isNotBlank() }?.let { subtitle ->
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.titleSmall,
                        color = s.onSurfaceVariant,
                    )
                }
            }

            if (offer.description.trim().isNotBlank()) {
                Text(
                    text = offer.description.trim(),
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
            }

            val metaParts = buildList {
                when {
                    offer.remaining != null && offer.totalLimit != null ->
                        add("${offer.remaining} of ${offer.totalLimit} left")
                    offer.remaining != null -> add("${offer.remaining} left")
                    offer.claimCount > 0 -> add("${offer.claimCount} claimed")
                }
                if (offer.perUserLimitOrDefault > 1) {
                    add("${offer.perUserLimitOrDefault} per account")
                }
                if (offer.claimState == "upcoming") {
                    formatOfferDate(offer.startsAt)?.let { add("Starts $it") }
                } else {
                    formatOfferDate(offer.endsAt)?.let { add("Ends $it") }
                }
            }
            if (metaParts.isNotEmpty()) {
                val soldOut = (offer.remaining ?: 1) <= 0
                Text(
                    text = metaParts.joinToString(" · "),
                    style = MaterialTheme.typography.labelSmall,
                    color = if (soldOut || offer.claimState == "ended") s.error else s.onSurfaceVariant,
                )
            }

            offer.terms?.trim()?.takeIf { it.isNotBlank() }?.let { terms ->
                Text(
                    text = "Terms: $terms",
                    style = MaterialTheme.typography.labelSmall,
                    color = s.outline,
                )
            }

            if (offer.claimedByMe) {
                offer.myClaim?.let { claim ->
                    ClaimCodeStrip(claim = claim, onCopy = { copy(it) })
                }
            }

            HorizontalDivider(color = s.outlineVariant)

            when {
                claiming -> {
                    StitchPrimaryButton(
                        text = "Claiming…",
                        onClick = {},
                        enabled = false,
                        busy = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                offer.canClaim && !signedIn -> {
                    StitchPrimaryButton(
                        text = "Sign in to claim",
                        onClick = onSignIn,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                offer.canClaim -> {
                    val cta = offer.ctaLabel?.trim()?.takeIf { it.isNotBlank() } ?: "Claim offer"
                    StitchPrimaryButton(
                        text = cta,
                        onClick = onClaim,
                        icon = Icons.Default.Redeem,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                else -> {
                    val (label, tone) = when (offer.claimState) {
                        "claimed" -> "Claimed" to BadgeTone.SUCCESS
                        "sold_out" -> "Sold out" to BadgeTone.WARNING
                        "upcoming" -> "Coming soon" to BadgeTone.PRIMARY
                        "ended" -> "Ended" to BadgeTone.NEUTRAL
                        else -> "Unavailable" to BadgeTone.NEUTRAL
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Start,
                    ) {
                        StitchBadge(text = label, tone = tone)
                    }
                }
            }

            val url = offer.ctaUrl?.trim().orEmpty()
            if (url.startsWith("https://") || url.startsWith("http://")) {
                TextButton(
                    onClick = { runCatching { uriHandler.openUri(url) } },
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "Learn more",
                        style = MaterialTheme.typography.labelMedium,
                        color = s.primary,
                    )
                }
            }
        }
    }
}

@Composable
private fun ClaimCodeStrip(
    claim: PikpamOfferClaim,
    onCopy: (String) -> Unit,
) {
    val s = LocalStitchPalette.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(s.successContainer)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = "Claim code",
                    style = MaterialTheme.typography.labelSmall,
                    color = s.onSuccessContainer.copy(alpha = 0.75f),
                )
                Text(
                    text = claim.claimCode.trim(),
                    style = MaterialTheme.typography.labelLarge.copy(fontFamily = FontFamily.Monospace),
                    color = s.onSuccessContainer,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            IconButton(
                onClick = { onCopy(claim.claimCode.trim()) },
                modifier = Modifier.size(34.dp),
            ) {
                Icon(
                    Icons.Default.ContentCopy,
                    contentDescription = "Copy claim code",
                    tint = s.onSuccessContainer,
                    modifier = Modifier.size(17.dp),
                )
            }
        }
        val reward = claim.rewardCode?.trim().orEmpty()
        if (reward.isNotEmpty()) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "Reward code",
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSuccessContainer.copy(alpha = 0.75f),
                    )
                    Text(
                        text = reward,
                        style = MaterialTheme.typography.labelLarge.copy(fontFamily = FontFamily.Monospace),
                        color = s.onSuccessContainer,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                IconButton(
                    onClick = { onCopy(reward) },
                    modifier = Modifier.size(34.dp),
                ) {
                    Icon(
                        Icons.Default.ContentCopy,
                        contentDescription = "Copy reward code",
                        tint = s.onSuccessContainer,
                        modifier = Modifier.size(17.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun OfferSignInDialog(
    state: AppUiState,
    initialEmail: String,
    onDismiss: () -> Unit,
    onSignIn: (String, String) -> Unit,
) {
    val s = LocalStitchPalette.current
    var email by remember { mutableStateOf(initialEmail) }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!state.pikpamBusy) onDismiss() },
        title = { Text("Sign in to Pikpam") },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "Use your Pikpam account to claim offers and receive credits.",
                    style = MaterialTheme.typography.bodySmall,
                    color = s.onSurfaceVariant,
                )
                StitchInputField(
                    value = email,
                    onValueChange = {
                        email = it
                        localError = null
                    },
                    label = "Pikpam Email",
                    placeholder = "you@example.com",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                )
                StitchInputField(
                    value = password,
                    onValueChange = {
                        password = it
                        localError = null
                    },
                    label = "Pikpam Password",
                    placeholder = "••••••••••••",
                    visualTransformation = if (showPassword) {
                        VisualTransformation.None
                    } else {
                        PasswordVisualTransformation()
                    },
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                imageVector = if (showPassword) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                                contentDescription = "Toggle password",
                                tint = s.onSurfaceVariant,
                            )
                        }
                    },
                )
                val errorText = localError ?: state.errorMessage
                if (!errorText.isNullOrBlank()) {
                    Text(
                        text = errorText,
                        style = MaterialTheme.typography.labelSmall,
                        color = s.error,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = email.isNotBlank() && password.isNotBlank() && !state.pikpamBusy,
                onClick = {
                    if (email.isBlank() || password.isBlank()) {
                        localError = "Enter your Pikpam email and password."
                    } else {
                        onSignIn(email, password)
                    }
                },
            ) {
                Text(if (state.pikpamBusy) "Signing in…" else "Sign in")
            }
        },
        dismissButton = {
            TextButton(enabled = !state.pikpamBusy, onClick = onDismiss) { Text("Cancel") }
        },
    )
}
