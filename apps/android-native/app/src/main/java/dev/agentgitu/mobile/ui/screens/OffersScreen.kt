package dev.agentgitu.mobile.ui.screens

import android.widget.Toast
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.sp
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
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
import dev.agentgitu.mobile.ui.viewmodel.OfferCelebrationEvent
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.sin
import kotlin.random.Random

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

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(s.surface),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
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
                if (signedIn && state.offers.isNotEmpty()) {
                    item(key = "offers_vault_hero") {
                        val claimableCount = state.offers.count { it.canClaim && !it.claimedByMe }
                        val collectedCount = state.offers.count { it.claimedByMe || it.claimState == "claimed" }
                        val gold = Color(0xFFFBBF24)
                        val emerald = Color(0xFF34D399)
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(20.dp),
                            color = s.surfaceContainerHigh,
                            border = BorderStroke(1.dp, gold.copy(alpha = 0.45f)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(
                                        Brush.verticalGradient(
                                            listOf(gold.copy(alpha = 0.12f), Color.Transparent),
                                        ),
                                    )
                                    .padding(16.dp),
                            ) {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Icon(
                                            Icons.Default.AutoAwesome,
                                            contentDescription = null,
                                            tint = gold,
                                            modifier = Modifier.size(16.dp),
                                        )
                                        Text(
                                            text = "PIKPAM REWARDS VAULT",
                                            style = MaterialTheme.typography.labelSmall.copy(
                                                fontWeight = FontWeight.Bold,
                                                letterSpacing = 0.8.sp,
                                            ),
                                            color = gold,
                                        )
                                    }
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Column {
                                            Text(
                                                text = if (state.pikpamCreditsLabel.isNotBlank()) {
                                                    state.pikpamCreditsLabel
                                                } else {
                                                    "Rewards active"
                                                },
                                                style = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold),
                                                color = emerald,
                                            )
                                            Text(
                                                text = "Available credit balance",
                                                style = MaterialTheme.typography.labelSmall,
                                                color = s.onSurfaceVariant,
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            if (claimableCount > 0) {
                                                StitchBadge(
                                                    text = "$claimableCount ready",
                                                    tone = BadgeTone.WARNING,
                                                )
                                            }
                                            if (collectedCount > 0) {
                                                StitchBadge(
                                                    text = "$collectedCount claimed",
                                                    tone = BadgeTone.SUCCESS,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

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

        state.offerCelebration?.let { celebration ->
            OfferCelebrationOverlay(
                event = celebration,
                onFinished = { vm.clearOfferCelebration() },
            )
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

private data class ConfettiParticle(
    val originX: Float,
    val originY: Float,
    val vx: Float,
    val vy: Float,
    val gravity: Float,
    val drag: Float,
    val size: Float,
    val angle: Float,
    val spin: Float,
    val flutter: Float,
    val delay: Float,
    val kind: Int, // 0 = sparkle, 1 = circle, 2+ = ribbon
    val color: Color,
)

@Composable
private fun OfferCelebrationOverlay(
    event: OfferCelebrationEvent,
    onFinished: () -> Unit,
) {
    val s = LocalStitchPalette.current
    val haptic = LocalHapticFeedback.current
    val durationSec = 2.8f
    val progress = remember(event.id) { Animatable(0f) }
    val particles = remember(event.id) {
        val palette = listOf(
            Color(0xFFFBBF24), // warm gold
            Color(0xFF34D399), // emerald
            Color(0xFFF97316), // coral
            Color(0xFF60A5FA), // cobalt
            Color(0xFFC084FC), // violet
            Color(0xFFF8FAFC), // sparkle white
        )
        val rng = Random(event.id)
        List(72) { i ->
            val emitter = i % 3
            val (ox, oy, rad, speed) = when (emitter) {
                0 -> arrayOf(0.08f + rng.nextFloat() * 0.06f, 0.86f + rng.nextFloat() * 0.08f, -1.25f + rng.nextFloat() * 0.52f, 950f + rng.nextFloat() * 620f)
                1 -> arrayOf(0.86f + rng.nextFloat() * 0.06f, 0.86f + rng.nextFloat() * 0.08f, (-PI).toFloat() + 0.73f + rng.nextFloat() * 0.52f, 950f + rng.nextFloat() * 620f)
                else -> arrayOf(0.44f + rng.nextFloat() * 0.12f, 0.20f + rng.nextFloat() * 0.06f, rng.nextFloat() * (2f * PI.toFloat()), 360f + rng.nextFloat() * 580f)
            }
            ConfettiParticle(
                originX = ox,
                originY = oy,
                vx = cos(rad) * speed,
                vy = sin(rad) * speed - if (emitter == 2) 180f else 0f,
                gravity = 920f + rng.nextFloat() * 440f,
                drag = 0.9f + rng.nextFloat() * 0.75f,
                size = if (i % 5 == 1) 7f + rng.nextFloat() * 6f else 11f + rng.nextFloat() * 9f,
                angle = rng.nextFloat() * 360f,
                spin = (rng.nextFloat() - 0.5f) * 520f,
                flutter = 2.4f + rng.nextFloat() * 3.4f,
                delay = rng.nextFloat() * 0.16f,
                kind = i % 5,
                color = palette[rng.nextInt(palette.size)],
            )
        }
    }

    LaunchedEffect(event.id) {
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        progress.snapTo(0f)
        progress.animateTo(
            targetValue = 1f,
            animationSpec = tween(durationMillis = (durationSec * 1000).toInt(), easing = LinearEasing),
        )
        onFinished()
    }

    val elapsed = progress.value * durationSec
    val enter = (elapsed / 0.25f).coerceIn(0f, 1f)
    val popScale = if (enter < 1f) {
        val inv = 1f - enter
        1f - inv * inv * inv * 0.16f + sin(enter * PI.toFloat()) * 0.06f
    } else 1f
    val bannerAlpha = if (elapsed > durationSec - 0.55f) {
        ((durationSec - elapsed) / 0.55f).coerceIn(0f, 1f)
    } else enter

    Box(modifier = Modifier.fillMaxSize()) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            particles.forEach { p ->
                val pt = elapsed - p.delay
                if (pt <= 0f) return@forEach
                val alpha = ((durationSec - p.delay - pt) / 0.75f).coerceIn(0f, 1f)
                if (alpha <= 0.02f) return@forEach
                val damp = (1f - exp(-p.drag * pt)) / p.drag.coerceAtLeast(0.1f)
                val x = p.originX * w + p.vx * damp + sin(pt * p.flutter + p.angle) * 24f * pt.coerceAtMost(1.4f)
                val y = p.originY * h + p.vy * damp + 0.5f * p.gravity * pt * pt
                if (x < -40f || x > w + 40f || y < -40f || y > h + 40f) return@forEach
                val col = p.color.copy(alpha = alpha)
                when (p.kind) {
                    0 -> {
                        val r = p.size * (0.75f + 0.35f * abs(sin(pt * 9f + p.angle)))
                        drawLine(col, Offset(x - r, y), Offset(x + r, y), strokeWidth = 3.2f)
                        drawLine(col, Offset(x, y - r), Offset(x, y + r), strokeWidth = 3.2f)
                    }
                    1 -> drawCircle(col, radius = p.size * 0.55f, center = Offset(x, y))
                    else -> {
                        val rot = p.angle + p.spin * pt
                        val tumble = abs(cos(rot * 0.035f)).coerceAtLeast(0.28f)
                        rotate(degrees = rot, pivot = Offset(x, y)) {
                            drawRect(
                                color = col,
                                topLeft = Offset(x - p.size * 0.65f, y - p.size * 0.3f * tumble),
                                size = Size(p.size * 1.3f, p.size * 0.6f * tumble),
                            )
                        }
                    }
                }
            }
        }

        Surface(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(top = 72.dp, start = 24.dp, end = 24.dp)
                .scale(popScale)
                .alpha(bannerAlpha),
            shape = RoundedCornerShape(18.dp),
            color = s.surfaceContainerHigh,
            border = BorderStroke(1.5.dp, Color(0xFFFBBF24).copy(alpha = 0.8f)),
            shadowElevation = 10.dp,
        ) {
            Column(
                modifier = Modifier.padding(horizontal = 24.dp, vertical = 14.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = "BONUS CLAIMED",
                    style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.Bold),
                    color = Color(0xFFFBBF24),
                )
                Text(
                    text = event.rewardLabel.ifBlank { event.title },
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                    color = Color(0xFF34D399),
                )
                if (event.title.isNotBlank() && event.rewardLabel.isNotBlank()) {
                    Text(
                        text = event.title,
                        style = MaterialTheme.typography.bodySmall,
                        color = s.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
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

    val gold = Color(0xFFFBBF24)
    val coral = Color(0xFFF97316)
    val emerald = Color(0xFF34D399)
    val isClaimed = offer.claimedByMe || offer.claimState == "claimed"
    val isLiveClaimable = offer.canClaim && !isClaimed
    val accent = when {
        isClaimed -> emerald
        isLiveClaimable -> gold
        offer.claimState == "upcoming" -> s.primary
        else -> s.outline
    }

    fun copy(text: String) {
        clipboard.setText(AnnotatedString(text))
        Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(22.dp),
        color = s.surfaceContainerHigh,
        border = BorderStroke(
            width = if (isLiveClaimable) 1.25.dp else 1.dp,
            color = if (isLiveClaimable || isClaimed) accent.copy(alpha = 0.55f) else s.outlineVariant,
        ),
        shadowElevation = if (isLiveClaimable) 6.dp else 1.dp,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(
                    Brush.verticalGradient(
                        colors = listOf(
                            accent.copy(alpha = if (isLiveClaimable || isClaimed) 0.13f else 0.04f),
                            Color.Transparent,
                            Color.Transparent,
                        ),
                    ),
                ),
        ) {
            // Crisp top metallic sheen accent bar
            if (isLiveClaimable || isClaimed) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(horizontal = 24.dp)
                        .fillMaxWidth()
                        .height(3.dp)
                        .clip(RoundedCornerShape(bottomStart = 4.dp, bottomEnd = 4.dp))
                        .background(
                            Brush.horizontalGradient(
                                listOf(
                                    Color.Transparent,
                                    accent,
                                    if (isLiveClaimable) coral else accent,
                                    Color.Transparent,
                                ),
                            ),
                        ),
                )
            }

            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                // 1. Emblem + kicker + status badge row
                val badge = offer.badge?.trim()?.takeIf { it.isNotBlank() }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Surface(
                        shape = CircleShape,
                        color = accent.copy(alpha = 0.16f),
                        border = BorderStroke(1.dp, accent.copy(alpha = 0.5f)),
                        modifier = Modifier.size(38.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                imageVector = if (isClaimed) Icons.Default.Verified else Icons.Default.AutoAwesome,
                                contentDescription = null,
                                tint = accent,
                                modifier = Modifier.size(19.dp),
                            )
                        }
                    }
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text(
                            text = (badge ?: if (isClaimed) "REWARD COLLECTED" else "LIMITED REWARD").uppercase(Locale.US),
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = FontWeight.Bold,
                                letterSpacing = 0.6.sp,
                            ),
                            color = accent,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val dateText = when {
                            offer.claimState == "upcoming" -> formatOfferDate(offer.startsAt)?.let { "Opens $it" }
                            else -> formatOfferDate(offer.endsAt)?.let { "Valid until $it" }
                        } ?: if (offer.claimCount > 0) "${offer.claimCount} claimed" else null
                        if (dateText != null) {
                            Text(
                                text = dateText,
                                style = MaterialTheme.typography.labelSmall,
                                color = s.onSurfaceVariant,
                                maxLines = 1,
                            )
                        }
                    }
                    val (statusLabel, statusTone) = when {
                        isClaimed -> "Claimed" to BadgeTone.SUCCESS
                        isLiveClaimable -> "Available" to BadgeTone.WARNING
                        offer.claimState == "sold_out" -> "Sold out" to BadgeTone.ERROR
                        offer.claimState == "upcoming" -> "Soon" to BadgeTone.PRIMARY
                        offer.claimState == "ended" -> "Ended" to BadgeTone.NEUTRAL
                        else -> "Unavailable" to BadgeTone.NEUTRAL
                    }
                    StitchBadge(text = statusLabel, tone = statusTone)
                }

                // 2. Sculptural Hero Reward Value box
                if (offer.rewardCredits > 0.0) {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(16.dp),
                        color = accent.copy(alpha = 0.12f),
                        border = BorderStroke(1.dp, accent.copy(alpha = 0.35f)),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Text(
                                text = "+${formatOfferCredits(offer.rewardCredits)}",
                                style = MaterialTheme.typography.headlineMedium.copy(fontWeight = FontWeight.ExtraBold),
                                color = accent,
                            )
                            Column(verticalArrangement = Arrangement.spacedBy(1.dp)) {
                                Text(
                                    text = "BONUS CREDITS",
                                    style = MaterialTheme.typography.labelSmall.copy(
                                        fontWeight = FontWeight.Bold,
                                        letterSpacing = 0.5.sp,
                                    ),
                                    color = s.onSurface,
                                )
                                Text(
                                    text = if (isClaimed) "Added to your Pikpam balance" else "Instant credit to your account",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = s.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }

                // 3. Title, subtitle & description
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = offer.title.trim().ifBlank { "Offer" },
                        style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                        color = s.onSurface,
                    )
                    offer.subtitle?.trim()?.takeIf { it.isNotBlank() }?.let { subtitle ->
                        Text(
                            text = subtitle,
                            style = MaterialTheme.typography.titleSmall,
                            color = s.onSurfaceVariant,
                        )
                    }
                    if (offer.description.trim().isNotBlank()) {
                        Text(
                            text = offer.description.trim(),
                            style = MaterialTheme.typography.bodySmall,
                            color = s.onSurfaceVariant,
                        )
                    }
                }

                // 4. Scarcity bar (when remaining + totalLimit exist)
                val rem = offer.remaining
                val total = offer.totalLimit
                if (rem != null && total != null && total > 0) {
                    val frac = (rem.coerceAtLeast(0).toFloat() / total.toFloat()).coerceIn(0f, 1f)
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = "$rem of $total remaining",
                                style = MaterialTheme.typography.labelSmall,
                                color = if (rem <= 0) s.error else s.onSurfaceVariant,
                            )
                            if (offer.perUserLimitOrDefault > 1) {
                                Text(
                                    text = "${offer.perUserLimitOrDefault} per account",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = s.onSurfaceVariant,
                                )
                            }
                        }
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(5.dp)
                                .clip(CircleShape)
                                .background(s.outlineVariant.copy(alpha = 0.5f)),
                        ) {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth(frac)
                                    .fillMaxHeight()
                                    .clip(CircleShape)
                                    .background(accent),
                            )
                        }
                    }
                } else if (rem != null || offer.perUserLimitOrDefault > 1) {
                    val extras = buildList {
                        if (rem != null) add("$rem left")
                        if (offer.perUserLimitOrDefault > 1) add("${offer.perUserLimitOrDefault} per account")
                    }
                    Text(
                        text = extras.joinToString(" · "),
                        style = MaterialTheme.typography.labelSmall,
                        color = if ((rem ?: 1) <= 0) s.error else s.onSurfaceVariant,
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

                // Perforated dashed ticket divider
                Canvas(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(1.dp),
                ) {
                    drawLine(
                        color = accent.copy(alpha = if (isLiveClaimable) 0.45f else 0.25f),
                        start = Offset(0f, 0f),
                        end = Offset(size.width, 0f),
                        strokeWidth = 2f,
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(12f, 10f), 0f),
                    )
                }

                // 5. High-contrast CTA
                when {
                    claiming -> {
                        StitchPrimaryButton(
                            text = "Claiming reward…",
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
                        val cta = offer.ctaLabel?.trim()?.takeIf { it.isNotBlank() } ?: "Claim reward"
                        Button(
                            onClick = onClaim,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp),
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = gold,
                                contentColor = Color(0xFF141417),
                            ),
                        ) {
                            Icon(
                                Icons.Default.Redeem,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp),
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(
                                text = cta,
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                            )
                        }
                    }
                    isClaimed -> {
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp),
                            color = emerald.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, emerald.copy(alpha = 0.45f)),
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.Center,
                            ) {
                                Icon(
                                    Icons.Default.CheckCircle,
                                    contentDescription = null,
                                    tint = emerald,
                                    modifier = Modifier.size(16.dp),
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "Reward claimed",
                                    style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                                    color = emerald,
                                )
                            }
                        }
                    }
                    else -> {
                        val (label, tone) = when (offer.claimState) {
                            "sold_out" -> "All claimed" to BadgeTone.WARNING
                            "upcoming" -> "Opening soon" to BadgeTone.PRIMARY
                            "ended" -> "Offer ended" to BadgeTone.NEUTRAL
                            else -> "Unavailable" to BadgeTone.NEUTRAL
                        }
                        StitchBadge(text = label, tone = tone)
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
                            color = accent,
                        )
                    }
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
    val emerald = Color(0xFF34D399)
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = emerald.copy(alpha = 0.11f),
        border = BorderStroke(1.dp, emerald.copy(alpha = 0.4f)),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "VERIFIED VOUCHER",
                    style = MaterialTheme.typography.labelSmall.copy(
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.6.sp,
                    ),
                    color = emerald,
                )
                if (claim.creditsAwarded > 0.0) {
                    Text(
                        text = "+${formatOfferCredits(claim.creditsAwarded)} credited",
                        style = MaterialTheme.typography.labelSmall.copy(fontWeight = FontWeight.SemiBold),
                        color = emerald,
                    )
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = "Claim code",
                        style = MaterialTheme.typography.labelSmall,
                        color = s.onSurfaceVariant,
                    )
                    Text(
                        text = claim.claimCode.trim(),
                        style = MaterialTheme.typography.labelLarge.copy(
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                        ),
                        color = s.onSurface,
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
                        tint = emerald,
                        modifier = Modifier.size(17.dp),
                    )
                }
            }
            val reward = claim.rewardCode?.trim().orEmpty()
            if (reward.isNotEmpty()) {
                HorizontalDivider(color = emerald.copy(alpha = 0.25f))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            text = "Reward code",
                            style = MaterialTheme.typography.labelSmall,
                            color = s.onSurfaceVariant,
                        )
                        Text(
                            text = reward,
                            style = MaterialTheme.typography.labelLarge.copy(
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                            ),
                            color = emerald,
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
                            tint = emerald,
                            modifier = Modifier.size(17.dp),
                        )
                    }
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
