package main

import (
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"wander-step-server/internal/amap"
	"wander-step-server/internal/config"
	"wander-step-server/internal/db"
	"wander-step-server/internal/detail"
	"wander-step-server/internal/handlers"
	"wander-step-server/internal/planner"
	"wander-step-server/internal/releases"
	"wander-step-server/internal/syncsvc"
	"wander-step-server/internal/weather"
)

func main() {
	port := handlers.ResolveEnv("PORT", "3001")
	dataDir := handlers.ResolveEnv("DATA_DIR", "./data")
	publicDir := handlers.ResolveEnv("PUBLIC_DIR", "./public")
	adminPassword := os.Getenv("ADMIN_PASSWORD")

	if absData, err := filepath.Abs(dataDir); err == nil {
		dataDir = absData
	}
	if absPub, err := filepath.Abs(publicDir); err == nil {
		publicDir = absPub
	}

	store, err := db.Open(dataDir)
	if err != nil {
		log.Fatalf("❌ 数据库初始化失败: %v", err)
	}
	defer store.Close()

	cfgMgr, err := config.NewManager(store, dataDir)
	if err != nil {
		log.Fatalf("❌ 配置加载失败: %v", err)
	}

	popSvc := amap.NewPopularityService(store)
	amapClient := amap.NewClient(popSvc)
	detailSvc := detail.NewService(store, amapClient, popSvc)
	plannerSvc := planner.NewService(amapClient)
	syncSvc := syncsvc.NewService(store, popSvc)
	releaseSvc := releases.NewService(dataDir)
	weatherSvc := weather.NewService()

	srv := &handlers.Server{
		Store:         store,
		Cfg:           cfgMgr,
		Amap:          amapClient,
		Popularity:    popSvc,
		Detail:        detailSvc,
		Planner:       plannerSvc,
		Sync:          syncSvc,
		Releases:      releaseSvc,
		Weather:       weatherSvc,
		PublicDir:     publicDir,
		AdminPassword: adminPassword,
	}

	httpServer := &http.Server{
		Addr:              "0.0.0.0:" + port,
		Handler:           srv.Routes(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	fmt.Printf("\n🚀 步履寻味 (WanderStep Go Server) 已启动\n")
	fmt.Printf("   - 运行时: Go (原生高性能并发)\n")
	fmt.Printf("   - 数据库引擎: %s\n", store.Kind)
	fmt.Printf("   - 管理后台: http://localhost:%s/admin\n", port)
	fmt.Printf("   - 健康检查: http://localhost:%s/api/health\n\n", port)

	if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("❌ 服务异常退出: %v", err)
	}
}
