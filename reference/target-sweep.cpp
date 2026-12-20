// Native probe for benchmark.mjs two-planes-v1. Fixed input, all ships active.
#include <chrono>
#include <iostream>
#include <limits>
#include <thread>
#include <vector>

struct Ship {
    int id, side;
    double x, y, z;
};
struct Order { int ship, target; };

Order attack(const Ship& ship, const std::vector<Ship>& ships) {
    double best = std::numeric_limits<double>::infinity();
    int target = -1;
    for (const auto& other : ships) {
        if (other.side == ship.side) continue;
        const double dx = ship.x - other.x;
        const double dy = ship.y - other.y;
        const double dz = ship.z - other.z;
        const double cost = dx * dx + dy * dy + dz * dz;
        if (cost < best || (cost == best && other.id < target)) {
            best = cost;
            target = other.id;
        }
    }
    return {ship.id, target};
}

int main() {
    constexpr int count = 4096, width = 46;
    std::vector<Ship> ships;
    for (int id = 0; id < count; ++id) {
        const int slot = id / 2;
        ships.push_back({id, id % 2, slot % width * 100.0,
                         slot / width * 100.0, id % 2 * 1000.0});
    }
    using Clock = std::chrono::steady_clock;
    for (int workers : {1, 2, 4, 6, 12}) {
        std::cout << workers << " threads, cold then five sweeps (ms)";
        for (int run = 0; run < 6; ++run) {
            const auto start = Clock::now();
            std::vector<Order> orders(count);
            const auto batch = [&](int index) {
                for (int i = count * index / workers; i < count * (index + 1) / workers; ++i)
                    orders[i] = attack(ships[i], ships);
            };
            {
                std::vector<std::jthread> threads;
                for (int i = 1; i < workers; ++i) threads.emplace_back(batch, i);
                batch(0);
            } // Join before measuring and reading the orders.
            const std::chrono::duration<double, std::milli> elapsed = Clock::now() - start;
            for (int i = 0; i < count; ++i) {
                if (orders[i].ship != i || orders[i].target != (i ^ 1)) {
                    std::cerr << "Wrong order for ship " << i << '\n';
                    return 1;
                }
            }
            std::cout << ' ' << elapsed.count();
        }
        std::cout << '\n';
    }
}
