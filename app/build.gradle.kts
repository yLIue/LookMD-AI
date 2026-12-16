plugins { id("com.android.application") }

dependencies {
    testImplementation("junit:junit:4.13.2")
}

android {
    namespace = "dev.lookmd"
    compileSdk { version = release(36) { minorApiLevel = 1 } }

    defaultConfig {
        applicationId = "dev.lookmd"
        minSdk = 28
        targetSdk = 36
        versionCode = 5
        versionName = "0.1.4"
        val client = providers.gradleProperty("lookmd.githubClientId").orElse("").get()
        require(client.matches(Regex("[A-Za-z0-9_]*")))
        buildConfigField("String", "GITHUB_CLIENT_ID", "\"$client\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
