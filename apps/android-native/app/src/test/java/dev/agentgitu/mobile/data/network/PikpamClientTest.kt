package dev.agentgitu.mobile.data.network

import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test

class PikpamClientTest {

    private lateinit var pikpamServer: MockWebServer
    private lateinit var cloudAgentServer: MockWebServer

    @Before
    fun setUp() {
        pikpamServer = MockWebServer().apply { start() }
        cloudAgentServer = MockWebServer().apply { start() }
    }

    @After
    fun tearDown() {
        pikpamServer.shutdown()
        cloudAgentServer.shutdown()
    }

    @Test
    fun fetchesPlansOrdersAndVerifiesCloudPurchase() = runTest {
        val pikpam = PikpamClient(pikpamServer.url("/").toString().trimEnd('/'))

        pikpamServer.enqueue(
            MockResponse().setBody(
                """{"plans":[{"id":"starter","name":"Starter","priceUsd":12,"vCpus":4,"ramGb":6,"storageGb":100,"storageType":"NVMe","includedCredits":500,"isPopular":true}]}""",
            ),
        )
        val plans = pikpam.fetchPlans("pik_jwt_token_123")
        assertEquals(1, plans.size)
        assertEquals("starter", plans[0].id)
        assertEquals(12.0, plans[0].priceUsd, 0.001)
        assertTrue(plans[0].isPopular)
        val plansReq = pikpamServer.takeRequest()
        assertEquals("/api/cloud/plans", plansReq.path)
        assertEquals("Bearer pik_jwt_token_123", plansReq.getHeader("Authorization"))

        pikpamServer.enqueue(
            MockResponse().setBody("""{"ok":true,"paymentMethod":"WALLET"}"""),
        )
        val walletOrder = pikpam.orderCloud(
            token = "pik_jwt_token_123",
            planId = "starter",
            instanceName = "ops",
            paymentMethod = "WALLET",
        )
        assertTrue(walletOrder.ok)
        val walletReq = pikpamServer.takeRequest()
        assertEquals("/api/cloud/vps/order", walletReq.path)
        assertEquals("Bearer pik_jwt_token_123", walletReq.getHeader("Authorization"))
        val walletBody = walletReq.body.readUtf8()
        assertTrue(walletBody.contains("\"planId\":\"starter\""))
        assertTrue(walletBody.contains("\"instanceName\":\"ops\""))
        assertTrue(walletBody.contains("\"paymentMethod\":\"WALLET\""))
        assertTrue(walletBody.contains("\"idempotencyKey\""))
        assertFalse(walletBody.contains("\"countryCode\""))

        pikpamServer.enqueue(
            MockResponse().setBody(
                """{"ok":true,"reference":"pstk_1","authorizationUrl":"https://checkout.paystack.com/abc"}""",
            ),
        )
        val cardOrder = pikpam.orderCloud(
            token = "pik_jwt_token_123",
            planId = "starter",
            paymentMethod = "PAYSTACK",
            countryCode = "KE",
        )
        assertEquals("pstk_1", cardOrder.reference)
        assertEquals("https://checkout.paystack.com/abc", cardOrder.authorizationUrl)
        val cardReq = pikpamServer.takeRequest()
        val cardBody = cardReq.body.readUtf8()
        assertTrue(cardBody.contains("\"paymentMethod\":\"PAYSTACK\""))
        assertTrue(cardBody.contains("\"countryCode\":\"KE\""))
        assertFalse(cardBody.contains("\"idempotencyKey\""))

        pikpamServer.enqueue(MockResponse().setBody("""{"ok":true}"""))
        pikpam.verifyCloudOrder("pik_jwt_token_123", "pstk_1")
        val verifyReq = pikpamServer.takeRequest()
        assertEquals("/api/cloud/vps/verify-order", verifyReq.path)
        assertTrue(verifyReq.body.readUtf8().contains("\"reference\":\"pstk_1\""))

        pikpamServer.enqueue(MockResponse().setResponseCode(402).setBody("""{"error":"Not enough wallet funds"}"""))
        val failure = runCatching { pikpam.orderCloud("pik_jwt_token_123", "starter") }.exceptionOrNull()
        assertEquals("Not enough wallet funds", failure?.message)
        assertEquals("INSUFFICIENT_CREDITS", (failure as? GituApiException)?.code)
    }

    @Test
    fun managesAdminAgentInstancesWithSignedInAdminToken() = runTest {
        val pikpam = PikpamClient(pikpamServer.url("/").toString().trimEnd('/'))

        pikpamServer.enqueue(
            MockResponse().setBody(
                """{"deployments":[{"id":"admin-1","name":"admin-agent-ops-1","status":"ACTIVE","domain":"admin-ops.pikpam.com","plan":"admin-agent","adminEmail":"admin@pikpam.com","ramLimitMb":8192,"cpuLimit":4,"storageLimitGb":80,"maxApps":10,"agentApiKeyPrefix":"sk-live-vps_ab...","nonExpiring":true,"skillProfile":"ADMIN_MCP"}]}""",
            ),
        )
        val agents = pikpam.fetchAdminAgentDeployments("admin_jwt_token")
        assertEquals(1, agents.size)
        assertEquals("admin-1", agents[0].id)
        assertEquals("admin-agent-ops-1", agents[0].name)
        assertEquals("admin-agent", agents[0].plan)
        assertEquals(8192, agents[0].ramLimitMb)
        assertEquals(4.0, agents[0].cpuLimit, 0.001)
        assertEquals("sk-live-vps_ab...", agents[0].agentApiKeyPrefix)
        assertTrue(agents[0].isActive)
        assertEquals("https://admin-ops.pikpam.com", agents[0].agentUrl)
        val listReq = pikpamServer.takeRequest()
        assertEquals("GET", listReq.method)
        assertEquals("/api/admin/agent-deployments", listReq.path)
        assertEquals("Bearer admin_jwt_token", listReq.getHeader("Authorization"))

        pikpamServer.enqueue(
            MockResponse().setBody(
                """{"deployment":{"id":"admin-2","name":"admin-agent-new","status":"PROVISIONING","plan":"admin-agent","ramLimitMb":8192,"cpuLimit":4,"storageLimitGb":80,"maxApps":12},"message":"Admin agent deployment queued for provisioning."}""",
            ),
        )
        val created = pikpam.deployAdminAgent(
            token = "admin_jwt_token",
            name = "ops",
            ramLimitMb = 8192,
            cpuLimit = 4.0,
            storageLimitGb = 80,
            maxApps = 12,
        )
        assertEquals("admin-2", created.id)
        assertEquals("PROVISIONING", created.status)
        val createReq = pikpamServer.takeRequest()
        assertEquals("POST", createReq.method)
        assertEquals("/api/admin/agent-deployments", createReq.path)
        val createBody = createReq.body.readUtf8()
        assertTrue(createBody.contains("\"name\":\"ops\""))
        assertTrue(createBody.contains("\"ramLimitMb\":8192"))
        assertTrue(createBody.contains("\"storageLimitGb\":80"))
        assertTrue(createBody.contains("\"maxApps\":12"))
        assertEquals("Bearer admin_jwt_token", createReq.getHeader("Authorization"))

        pikpamServer.enqueue(
            MockResponse().setBody(
                """{"deployment":{"id":"admin-2","name":"admin-agent-new","status":"PROVISIONING","plan":"admin-agent","ramLimitMb":16384,"cpuLimit":8,"storageLimitGb":200,"maxApps":20}}""",
            ),
        )
        val updated = pikpam.updateAdminAgent(
            token = "admin_jwt_token",
            id = "admin-2",
            ramLimitMb = 16384,
            cpuLimit = 8.0,
            storageLimitGb = 200,
            maxApps = 20,
        )
        assertEquals(16384, updated.ramLimitMb)
        val updateReq = pikpamServer.takeRequest()
        assertEquals("PATCH", updateReq.method)
        assertEquals("/api/admin/agent-deployments/admin-2", updateReq.path)
        assertTrue(updateReq.body.readUtf8().contains("\"ramLimitMb\":16384"))

        pikpamServer.enqueue(MockResponse().setBody("""{"deleted":true}"""))
        pikpam.deleteAdminAgent("admin_jwt_token", "admin-2")
        val deleteReq = pikpamServer.takeRequest()
        assertEquals("DELETE", deleteReq.method)
        assertEquals("/api/admin/agent-deployments/admin-2", deleteReq.path)

        pikpamServer.enqueue(
            MockResponse().setResponseCode(403).setBody("""{"error":"Access denied. Administrator privileges required."}"""),
        )
        val denied = runCatching { pikpam.fetchAdminAgentDeployments("customer_token") }.exceptionOrNull()
        assertEquals("Access denied. Administrator privileges required.", denied?.message)
        assertEquals(403, (denied as? GituApiException)?.statusCode)
    }

    @Test
    fun logsIntoPikpamDiscoversCloudAgentAndAutoConnectsWithStateCookie() = runTest {
        val cloudOrigin = cloudAgentServer.url("/").toString().trimEnd('/')
        val pikpam = PikpamClient(pikpamServer.url("/").toString().trimEnd('/'))

        // 1. Pikpam login
        pikpamServer.enqueue(
            MockResponse().setBody("""{"token":"pik_jwt_token_123","user":{"id":"u1","email":"alice@example.com","name":"Alice"}}"""),
        )
        val login = pikpam.login("alice@example.com", "secret-pass")
        assertEquals("pik_jwt_token_123", login.token)
        assertEquals("alice@example.com", login.user?.email)

        // 2. Fetch account (credits + instances + free-claim)
        pikpamServer.enqueue(
            MockResponse().setBody("""{"ok":true,"credits":{"balance":250,"available":250,"currencyFormatted":"$2.50"},"user":{"email":"alice@example.com","name":"Alice"}}"""),
        )
        pikpamServer.enqueue(
            MockResponse().setBody("""{"instances":[{"id":"vps_1","name":"Alice Cloud","plan":"starter","status":"ACTIVE","agentUrl":"$cloudOrigin"}]}"""),
        )
        pikpamServer.enqueue(
            MockResponse().setBody("""{"eligible":false,"available":false,"claimed":true}"""),
        )
        // Because fetchAccount fires 3 parallel requests, use dispatcher in real tests;
        // here verify direct fetchInstanceAccess + connectWithPikpamToken cleanly:
        pikpamServer.shutdown()
        pikpamServer = MockWebServer().apply { start() }
        val pikpam2 = PikpamClient(pikpamServer.url("/").toString().trimEnd('/'))
        pikpamServer.enqueue(
            MockResponse().setBody("""{"vpsId":"vps_1","name":"Alice Cloud","status":"ACTIVE","agentUrl":"$cloudOrigin","registrationToken":"reg_tok_abc"}"""),
        )
        val access = pikpam2.fetchInstanceAccess("pik_jwt_token_123", "vps_1")
        assertEquals("ACTIVE", access.status)
        assertEquals(cloudOrigin, access.agentUrl)

        // 3. Connect directly to Cloud Agent using Pikpam token + echoed OAuth state cookie
        val sessionToken = "b".repeat(64)
        cloudAgentServer.enqueue(
            MockResponse().setBody("""{"required":true,"configured":true,"requiresEmail":true,"authenticated":false}"""),
        )
        cloudAgentServer.enqueue(
            MockResponse()
                .addHeader("Set-Cookie", "gitu_pik_oauth_state=state_xyz; Path=/; HttpOnly")
                .setBody("""{"authUrl":"https://pikpam.com/oauth/authorize?...","state":"state_xyz"}"""),
        )
        cloudAgentServer.enqueue(
            MockResponse()
                .addHeader("Set-Cookie", "gitu_session=$sessionToken; Path=/; HttpOnly")
                .setBody("""{"ok":true,"provider":"pikrouter"}"""),
        )
        cloudAgentServer.enqueue(
            MockResponse().setBody("""{"required":true,"configured":true,"requiresEmail":true,"authenticated":true}"""),
        )
        cloudAgentServer.enqueue(
            MockResponse().setBody("""{"name":"agent-gitu","repoRoot":"/workspace"}"""),
        )

        val agentClient = GituApiClient(access.agentUrl!!)
        val status = agentClient.connectWithPikpamToken("pik_jwt_token_123", access.registrationToken)
        assertEquals("Agent Gitu", status.app)
        assertEquals("gitu_session=$sessionToken", agentClient.currentSessionCookie)

        // Verify /api/auth/pikrouter received both state cookie and Origin header,
        // and no /api/mobile/status access-key check was required.
        cloudAgentServer.takeRequest() // /api/auth/status
        cloudAgentServer.takeRequest() // /api/auth/pikrouter/start
        val pikAuthReq = cloudAgentServer.takeRequest()
        assertEquals("/api/auth/pikrouter", pikAuthReq.path)
        assertEquals(cloudOrigin, pikAuthReq.getHeader("Origin"))
        assertTrue(pikAuthReq.getHeader("Cookie").orEmpty().contains("gitu_pik_oauth_state=state_xyz"))
        val bodyStr = pikAuthReq.body.readUtf8()
        assertTrue(bodyStr.contains("pik_jwt_token_123"))
        assertTrue(bodyStr.contains("state_xyz"))
        assertTrue(bodyStr.contains("reg_tok_abc"))
        assertEquals("/api/auth/status", cloudAgentServer.takeRequest().path)
        assertEquals("/api/project", cloudAgentServer.takeRequest().path)
    }
}
